import { db } from '../db/index.ts';
import { stakingEvents, transactions } from '../db/schema.js';
import { eq, and, asc } from 'drizzle-orm';
import { STAKING_EPSILON, buildTickerLedger, rewardsUntil } from '../utils/stakingLedger.js';
import { formatCoverageQuantity } from '../utils/transactionRules.js';
import { DAY_MS, checkSellCoverage } from '../utils/portfolio.js';

export function roundCoin(value) {
  return Number((Number(value) || 0).toFixed(8));
}

/** Movimiento rechazado: deshace la transacción de BD y su mensaje es para el usuario */
export class StakingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const ofTicker = (table, userId, ticker) => and(eq(table.userId, userId), eq(table.assetTicker, ticker));

async function loadTicker(tx, userId, ticker) {
  const txs = await tx.select().from(transactions).where(ofTicker(transactions, userId, ticker));
  const events = await tx.select().from(stakingEvents).where(ofTicker(stakingEvents, userId, ticker));
  return { transactions: txs, events, ledger: buildTickerLedger({ transactions: txs, events }) };
}

/**
 * Hace un cambio en las transacciones o el staking de una moneda y comprueba el resultado: si el
 * libro queda peor de lo que estaba (más en staking que en cartera, retiradas de más, movimientos
 * sueltos o ventas sin cubrir), se deshace todo. Solo se rechaza lo que empeora, para no bloquear a
 * quien ya tuviera datos incoherentes.
 *
 * @param {{ userId: string, ticker: string }} scope
 * @param {(tx: object, before: object) => Promise<any>} change
 * @param {(detail: { excess: number, before: object }) => string} [describeExcess] - mensaje cuando
 *   habría más en staking que en cartera
 */
export async function changeWithStakingCheck({ userId, ticker }, change, describeExcess) {
  return await db.transaction(async (tx) => {
    const before = await loadTicker(tx, userId, ticker);
    const result = await change(tx, before);
    const after = await loadTicker(tx, userId, ticker);
    const worse = (key) => after.ledger[key] - before.ledger[key] > STAKING_EPSILON;

    const coverage = checkSellCoverage(before.transactions, after.transactions);
    if (!coverage.ok) {
      throw new StakingError(
        `Con este cambio quedarían ventas sin cubrir: faltarían ${formatCoverageQuantity(coverage.missingQuantity)} ${ticker} en cartera`
      );
    }
    if (worse('orphans')) {
      throw new StakingError(`En esa fecha no tenías ${ticker} en staking, o quedarían movimientos sin su alta`);
    }
    if (worse('overdrawn')) {
      throw new StakingError(`Se retiraría del staking más ${ticker} del que había en esa fecha`);
    }
    if (worse('excess')) {
      const excess = after.ledger.excess - before.ledger.excess;
      throw new StakingError(
        describeExcess?.({ excess, before }) ??
          `Quedarían más ${ticker} en staking que en cartera (${formatCoverageQuantity(excess)} de más). Corrige antes el staking.`
      );
    }
    return result;
  });
}

export async function findStakingEventsByUser(userId) {
  return await db
    .select()
    .from(stakingEvents)
    .where(eq(stakingEvents.userId, userId))
    .orderBy(asc(stakingEvents.eventDate), asc(stakingEvents.id));
}

/** Movimientos de todos los usuarios (para el cron de snapshots) */
export async function findAllStakingEvents() {
  return await db.select().from(stakingEvents).orderBy(asc(stakingEvents.eventDate), asc(stakingEvents.id));
}

export async function findStakingEventById(id, userId) {
  const [event] = await db
    .select()
    .from(stakingEvents)
    .where(and(eq(stakingEvents.id, id), eq(stakingEvents.userId, userId)))
    .limit(1);
  return event ?? null;
}

async function insertEvent(tx, values) {
  const [event] = await tx.insert(stakingEvents).values({ principalAmount: 0, createdAt: new Date(), ...values }).returning();
  return event;
}

const stakeExcess = (ticker, amount, date) => ({ excess, before }) => {
  // Ese día sí había monedas: el problema son ventas posteriores de lo que estaría en staking
  const untilDate = (list, key) => list.filter((item) => new Date(item[key]).getTime() < date.getTime() + DAY_MS);
  const thatDay = buildTickerLedger({
    transactions: untilDate(before.transactions, 'date'),
    events: untilDate(before.events, 'eventDate'),
  });
  if (thatDay.free - amount > -STAKING_EPSILON) {
    return `Después de esa fecha vendiste ${ticker} que estaría en staking: indica también cuándo lo retiraste`;
  }

  const available = roundCoin(amount - excess);
  return available > 0
    ? `No puedes poner en staking más de ${formatCoverageQuantity(available)} ${ticker} en esa fecha`
    : `No tienes balance disponible de ${ticker} para hacer staking en esa fecha`;
};

/** Alta: abre un staking o se suma al que esté abierto. `withdrawnDate`: ya se retiró todo ese día */
export async function addStake({ userId, assetTicker, amountStaked, manualApy, lockPeriodDays, startDate, withdrawnDate = null }) {
  return await changeWithStakingCheck(
    { userId, ticker: assetTicker },
    async (tx, before) => {
      const event = await insertEvent(tx, {
        userId, assetTicker, eventType: 'STAKE', eventDate: startDate,
        principalAmount: roundCoin(amountStaked), apy: manualApy, lockDays: lockPeriodDays,
      });
      if (withdrawnDate) await insertUnstake(tx, { userId, assetTicker, date: withdrawnDate, all: true });
      return { action: before.ledger.stakings.at(-1)?.isOpen ? 'updated' : 'created', event };
    },
    stakeExcess(assetTicker, amountStaked, startDate)
  );
}

function insertUnstake(tx, { userId, assetTicker, date, all, amount, transactionId = null }) {
  return insertEvent(tx, {
    userId, assetTicker, eventType: 'UNSTAKE', eventDate: date,
    principalAmount: all ? 0 : roundCoin(amount), withdrawAll: all, transactionId,
  });
}

/** Retirada sin venta. Con `brokerTotal` apunta antes la recompensa que falte hasta ese total */
export async function addUnstake({ userId, assetTicker, brokerTotal = null, ...data }) {
  return await changeWithStakingCheck({ userId, ticker: assetTicker }, async (tx, before) => {
    const reward = missingReward({ brokerTotal, date: data.date, assetTicker }, before.events);
    if (reward > 0) await insertReward(tx, { userId, assetTicker, date: data.date, amount: reward });
    return insertUnstake(tx, { userId, assetTicker, ...data });
  });
}

/** Compra a coste 0 con la que una recompensa entra en cartera */
async function insertRewardTransaction(tx, { userId, assetTicker, amount, date }) {
  const [created] = await tx
    .insert(transactions)
    .values({ userId, assetTicker, type: 'BUY', quantity: amount, pricePerUnit: 0, fees: 0, date, createdAt: new Date() })
    .returning();
  return created.id;
}

async function insertReward(tx, { userId, assetTicker, date, amount }) {
  const transactionId = amount > 0 ? await insertRewardTransaction(tx, { userId, assetTicker, amount, date }) : null;
  return insertEvent(tx, { userId, assetTicker, eventType: 'REWARD', eventDate: date, rewardAmount: amount, transactionId });
}

/** Recompensa que falta por apuntar para llegar al total del bróker; 0 si ya está toda o no se da */
function missingReward({ brokerTotal, date, assetTicker }, events) {
  if (brokerTotal === null) return 0;
  const noted = rewardsUntil(events, date);
  const missing = roundCoin(brokerTotal - noted);
  if (missing < 0) {
    throw new StakingError(`Los beneficios totales no pueden ser menores que los ${formatCoverageQuantity(noted)} ${assetTicker} ya apuntados hasta esa fecha`);
  }
  return missing;
}

/** La recompensa que trae una venta: la indicada, o la que falte hasta el total del bróker */
export async function resolveSaleReward({ userId, ticker, date, staking }) {
  if (staking.brokerTotal === null) return staking.reward;
  const events = await db.select().from(stakingEvents).where(ofTicker(stakingEvents, userId, ticker));
  return missingReward({ brokerTotal: staking.brokerTotal, date, assetTicker: ticker }, events);
}

/** Lo recibido de verdad: tal cual, o el total del bróker menos lo que ya estaba apuntado */
function resolveReward({ amount, brokerTotal, date, assetTicker }, events, exceptId = null) {
  if (brokerTotal === null || brokerTotal === undefined) return roundCoin(amount);
  const noted = rewardsUntil(events, date, exceptId);
  const received = roundCoin(brokerTotal - noted);
  if (received <= 0) {
    throw new StakingError(`Ya tienes apuntadas recompensas por ${formatCoverageQuantity(noted)} ${assetTicker} hasta esa fecha: el total tiene que ser mayor`);
  }
  return received;
}

/** Recompensa recibida: entra en cartera a coste 0 y se queda dentro del staking */
export async function addReward({ userId, ...data }) {
  return await changeWithStakingCheck({ userId, ticker: data.assetTicker }, (tx, before) =>
    insertReward(tx, { userId, assetTicker: data.assetTicker, date: data.date, amount: resolveReward(data, before.events) })
  );
}

/** Corrige un movimiento. `data` son los datos ya validados del tipo de movimiento que es */
export async function updateStakingEvent(event, data) {
  const { userId, assetTicker, id } = event;
  const save = (tx, values) => tx.update(stakingEvents).set(values).where(eq(stakingEvents.id, id));

  if (event.eventType === 'STAKE') {
    return await changeWithStakingCheck(
      { userId, ticker: assetTicker },
      (tx) => save(tx, { principalAmount: roundCoin(data.amountStaked), apy: data.manualApy, lockDays: data.lockPeriodDays, eventDate: data.startDate }),
      stakeExcess(assetTicker, data.amountStaked, data.startDate)
    );
  }

  if (event.eventType === 'UNSTAKE') {
    return await changeWithStakingCheck({ userId, ticker: assetTicker }, (tx) =>
      save(tx, { principalAmount: data.all ? 0 : roundCoin(data.amount), withdrawAll: data.all, eventDate: data.date })
    );
  }

  return await changeWithStakingCheck({ userId, ticker: assetTicker }, async (tx, before) => {
    const amount = resolveReward({ ...data, assetTicker }, before.events, id);
    let { transactionId } = event;
    if (transactionId && amount > 0) {
      await tx.update(transactions).set({ quantity: amount, date: data.date }).where(eq(transactions.id, transactionId));
    } else if (transactionId) {
      await tx.delete(transactions).where(eq(transactions.id, transactionId));
      transactionId = null;
    } else if (amount > 0) {
      transactionId = await insertRewardTransaction(tx, { userId, assetTicker, amount, date: data.date });
    }
    await save(tx, { rewardAmount: amount, eventDate: data.date, transactionId });
  });
}

/** Borra un movimiento; con una recompensa se va también su compra a coste 0 */
export async function deleteStakingEvent(event) {
  await changeWithStakingCheck({ userId: event.userId, ticker: event.assetTicker }, async (tx) => {
    await tx.delete(stakingEvents).where(eq(stakingEvents.id, event.id));
    if (event.eventType === 'REWARD' && event.transactionId) {
      await tx.delete(transactions).where(eq(transactions.id, event.transactionId));
    }
  });
}

/**
 * Registra una venta junto con lo que dice del staking: la recompensa que la completa y lo que se
 * ha sacado para venderla. O se guarda todo o nada.
 * @param {{ sale: object, staking: { withdraw: string, amount: number, reward: number } }} input
 */
export async function createSaleWithStaking({ sale, staking }) {
  const { userId, assetTicker, date, quantity } = sale;
  return await changeWithStakingCheck(
    { userId, ticker: assetTicker },
    async (tx) => {
      if (staking.reward > 0) await insertReward(tx, { userId, assetTicker, date, amount: roundCoin(staking.reward) });
      const [created] = await tx.insert(transactions).values({ ...sale, type: 'SELL', createdAt: new Date() }).returning();
      if (staking.withdraw !== 'NONE') {
        await insertUnstake(tx, {
          userId, assetTicker, date, all: staking.withdraw === 'ALL', amount: staking.amount, transactionId: created.id,
        });
      }
      return created;
    },
    ({ excess }) =>
      `Para vender ${formatCoverageQuantity(quantity)} ${assetTicker} tienes que sacar del staking al menos ${formatCoverageQuantity(excess + staking.amount)}`
  );
}

/** Edita una transacción y arrastra el movimiento de staking que dependa de ella */
export async function updateTransactionWithStaking(transaction, updates) {
  await changeWithStakingCheck({ userId: transaction.userId, ticker: transaction.assetTicker }, async (tx, before) => {
    for (const event of before.events.filter((item) => item.transactionId === transaction.id)) {
      if (updates.type && updates.type !== transaction.type) {
        throw new StakingError('Esta transacción está unida a un movimiento de staking: no se puede cambiar de compra a venta');
      }
      const quantity = updates.quantity ?? transaction.quantity;
      const values = {};
      if (updates.date) values.eventDate = updates.date;
      if (event.eventType === 'REWARD') values.rewardAmount = roundCoin(quantity);
      // Se había sacado justo lo vendido: sigue siendo justo lo vendido
      else if (!event.withdrawAll && Math.abs(event.principalAmount - transaction.quantity) < STAKING_EPSILON) {
        values.principalAmount = roundCoin(quantity);
      }
      if (Object.keys(values).length > 0) {
        await tx.update(stakingEvents).set(values).where(eq(stakingEvents.id, event.id));
      }
    }
    await tx.update(transactions).set(updates).where(eq(transactions.id, transaction.id));
  });
}

/** Borra una transacción y el movimiento de staking que dependa de ella */
export async function deleteTransactionWithStaking(transaction) {
  await changeWithStakingCheck({ userId: transaction.userId, ticker: transaction.assetTicker }, async (tx) => {
    await tx
      .delete(stakingEvents)
      .where(and(eq(stakingEvents.userId, transaction.userId), eq(stakingEvents.transactionId, transaction.id)));
    await tx.delete(transactions).where(eq(transactions.id, transaction.id));
  });
}
