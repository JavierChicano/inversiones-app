/**
 * Libro de staking. Solo se guarda lo que ha pasado (altas, retiradas y recompensas) y todo lo demás
 * se calcula aquí: la primera alta de una moneda abre un staking, las siguientes se suman a él y se
 * cierra cuando no queda nada dentro. La recompensa y el APY real son del staking entero.
 *
 * Las recompensas se quedan dentro del staking y generan más, hasta que se retiran.
 */
import { DAY_MS, normalizeQuantity, toTime } from './portfolio.js';

/** Margen para comparar cantidades sumadas en coma flotante con otras redondeadas a 8 decimales */
export const STAKING_EPSILON = 2e-8;

const YEAR_DAYS = 365;

/** Lo que da `amount` en `days` días. El APY ya incluye el interés compuesto: en un año da justo ese % */
export function stakingYield(amount, apy, days) {
  return amount * ((1 + apy / 100) ** (days / YEAR_DAYS) - 1);
}

/** Lo mismo al día, al mes y al año */
export function yieldByPeriod(amount, apy) {
  return {
    day: stakingYield(amount, apy, 1),
    month: stakingYield(amount, apy, YEAR_DAYS / 12),
    year: stakingYield(amount, apy, YEAR_DAYS),
  };
}

const dayOf = (time) => Math.floor(time / DAY_MS);
const clean = (value) => (Math.abs(value) < STAKING_EPSILON ? 0 : value);

/** Dentro de un mismo día: lo que entra va antes que lo que sale, lo registres cuando lo registres */
const ORDER = { BUY: 0, REWARD: 1, STAKE: 2, UNSTAKE: 3, SELL: 4 };

function toEntries(transactions, events) {
  const entries = [];
  for (const tx of transactions) {
    const time = toTime(tx.date);
    entries.push({ kind: tx.type, time, day: dayOf(time), id: tx.id, quantity: Number(tx.quantity) || 0 });
  }
  for (const event of events) {
    const time = toTime(event.eventDate ?? event.createdAt);
    const kind = event.eventType === 'CLOSE' ? 'UNSTAKE' : event.eventType;
    entries.push({
      kind,
      time,
      day: dayOf(time),
      id: event.id,
      event,
      quantity: Number(kind === 'REWARD' ? event.rewardAmount : event.principalAmount) || 0,
      all: Boolean(event.withdrawAll) || event.eventType === 'CLOSE',
    });
  }
  return entries
    .filter((entry) => entry.kind in ORDER)
    .sort((a, b) => a.day - b.day || ORDER[a.kind] - ORDER[b.kind] || a.time - b.time || a.id - b.id);
}

/**
 * Libro de una sola moneda.
 * @param {{ transactions: Array, events: Array, now?: Date }} input - solo filas de esa moneda
 * @returns {{
 *   held: number, staked: number, free: number, stakings: Array<object>,
 *   excess: number, overdrawn: number, orphans: number
 * }}
 *   `stakings` va del más antiguo al más reciente. Los tres últimos campos miden incoherencias:
 *   lo máximo que llegó a haber en staking de más respecto a la cartera, lo retirado de más y los
 *   movimientos sin ningún staking al que pertenecer.
 */
export function buildTickerLedger({ transactions = [], events = [], now = new Date() }) {
  const entries = toEntries(transactions, events);
  const stakings = [];
  let held = 0;
  let current = null;
  let excess = 0;
  let overdrawn = 0;
  let orphans = 0;

  /** Cuenta el tiempo pasado hasta `time`: monedas × días y lo estimado desde la última recompensa */
  const advance = (staking, time) => {
    const days = Math.max(0, time - staking.cursor) / DAY_MS;
    staking.coinDays += staking.balance * days;
    // Lo ganado y aún sin apuntar también genera recompensa
    staking.accrued += stakingYield(staking.balance + staking.accrued, staking.apy, days);
    staking.cursor = Math.max(staking.cursor, time);
  };

  const addMovement = (staking, entry, quantity, balance) => {
    staking.movements.push({
      id: entry.event.id,
      type: entry.kind,
      date: new Date(entry.time).toISOString(),
      quantity,
      balance,
      all: entry.all,
      apy: entry.event.apy ?? null,
      lockDays: entry.event.lockDays ?? 0,
      transactionId: entry.event.transactionId ?? null,
    });
  };

  entries.forEach((entry, index) => {
    if (entry.kind === 'BUY') held += entry.quantity;
    if (entry.kind === 'SELL') held -= entry.quantity;

    if (entry.kind === 'STAKE') {
      if (!current) {
        current = {
          id: entry.id, start: entry.time, end: null, balance: 0, cursor: entry.time, coinDays: 0, accrued: 0,
          rewards: 0, rewardCount: 0, rewardedCoinDays: 0, apy: 0, lockDays: 0, stakeCount: 0, stakedIn: 0, movements: [],
        };
        stakings.push(current);
      }
      advance(current, entry.time);
      current.balance += entry.quantity;
      current.apy = Number(entry.event.apy) || 0;
      current.lockDays = Number(entry.event.lockDays) || 0;
      current.stakeCount += 1;
      current.stakedIn += entry.quantity;
      addMovement(current, entry, entry.quantity, clean(current.balance));
    }

    if (entry.kind === 'REWARD') {
      // Las últimas recompensas pueden llegar días después de retirar: son del staking recién cerrado
      const staking = current ?? stakings.at(-1);
      if (!staking) {
        orphans += 1;
      } else {
        if (current) {
          advance(current, entry.time);
          current.balance += entry.quantity;
          current.accrued = 0;
        }
        staking.rewards += entry.quantity;
        staking.rewardCount += 1;
        staking.rewardedCoinDays = staking.coinDays;
        addMovement(staking, entry, entry.quantity, current ? clean(current.balance) : null);
      }
    }

    if (entry.kind === 'UNSTAKE') {
      if (!current) {
        orphans += 1;
      } else {
        advance(current, entry.time);
        const quantity = entry.all ? current.balance : Math.min(entry.quantity, current.balance);
        if (!entry.all) overdrawn += clean(entry.quantity - quantity);
        current.balance = clean(current.balance - quantity);
        addMovement(current, entry, -quantity, current.balance);
        if (current.balance === 0) {
          current.end = entry.time;
          current = null;
        }
      }
    }

    // Lo que había en staking no puede superar lo que había en cartera al acabar el día
    const lastOfDay = entries[index + 1]?.day !== entry.day;
    if (lastOfDay && current) excess = Math.max(excess, clean(current.balance - held));
  });

  if (current) advance(current, Math.max(current.cursor, toTime(now)));

  held = normalizeQuantity(held);
  const staked = current?.balance ?? 0;

  return {
    held,
    staked,
    free: Math.max(0, clean(held - staked)),
    excess,
    overdrawn,
    orphans,
    stakings: stakings.map((staking) => {
      const isOpen = staking.end === null;
      // Abierto, se mide hasta la última recompensa: lo posterior aún no se ha cobrado
      const coinDays = isOpen ? staking.rewardedCoinDays : staking.coinDays;
      const days = (staking.cursor - staking.start) / DAY_MS;
      return {
        id: staking.id,
        isOpen,
        startDate: new Date(staking.start).toISOString(),
        endDate: isOpen ? null : new Date(staking.end).toISOString(),
        amount: staking.balance,
        // Lo puesto en total, y cuánto hubo de media: es sobre la media sobre la que rinde
        stakedIn: normalizeQuantity(staking.stakedIn),
        averageAmount: days > 0 ? staking.coinDays / days : staking.stakedIn,
        apy: staking.apy,
        lockDays: staking.lockDays,
        stakeCount: staking.stakeCount,
        rewards: staking.rewards,
        // Cerrado y sin ninguna recompensa apuntada (ni siquiera «no hubo»)
        rewardPending: !isOpen && staking.rewardCount === 0,
        rewardCount: staking.rewardCount,
        realApy: staking.rewards > 0 && coinDays > 0 ? (staking.rewards / coinDays) * YEAR_DAYS * 100 : null,
        estimatedReward: isOpen ? staking.accrued : 0,
        movements: staking.movements,
      };
    }),
  };
}

/**
 * Libros de todas las monedas que tienen algún movimiento de staking.
 * @returns {Map<string, ReturnType<typeof buildTickerLedger>>}
 */
export function buildStakingLedgers({ transactions = [], events = [], now = new Date() }) {
  const ledgers = new Map();
  for (const ticker of new Set(events.map((event) => event.assetTicker))) {
    ledgers.set(
      ticker,
      buildTickerLedger({
        transactions: transactions.filter((tx) => tx.assetTicker === ticker),
        events: events.filter((event) => event.assetTicker === ticker),
        now,
      })
    );
  }
  return ledgers;
}

/** Lo mismo que `rewardsUntil`, a partir de los stakings que devuelve GET /api/staking */
export function notedRewards(stakings, ticker, date, exceptId = null) {
  return stakings
    .filter((staking) => staking.assetTicker === ticker)
    .flatMap((staking) => staking.movements)
    .filter((movement) => movement.type === 'REWARD' && movement.id !== exceptId && movement.date.slice(0, 10) <= date)
    .reduce((sum, movement) => sum + movement.quantity, 0);
}

/** Suma de recompensas apuntadas hasta el final del día de `date` (sin contar `exceptId`) */
export function rewardsUntil(events, date, exceptId = null) {
  const day = dayOf(toTime(date));
  return events
    .filter((event) => event.eventType === 'REWARD' && event.id !== exceptId && dayOf(toTime(event.eventDate ?? event.createdAt)) <= day)
    .reduce((sum, event) => sum + (Number(event.rewardAmount) || 0), 0);
}
