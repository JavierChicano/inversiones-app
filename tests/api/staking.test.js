import { beforeEach, describe, expect, test } from 'bun:test';
import { db } from '@/lib/db/index';
import { transactions } from '@/lib/db/schema';
import { GET as getStaking, POST as addMovement } from '@/app/api/staking/route';
import { DELETE as deleteMovement, PUT as updateMovement } from '@/app/api/staking/[id]/route';
import { GET as listTransactions, POST as createTransaction } from '@/app/api/transactions/route';
import { GET as getStats } from '@/app/api/dashboard/stats/route';
import { DELETE as deleteTransaction, PUT as updateTransaction } from '@/app/api/transactions/[id]/route';
import { createTestUser, query, resetDatabase, seedAssets } from '../helpers/db.js';
import { call } from '../helpers/http.js';

beforeEach(async () => {
  await resetDatabase();
  await seedAssets([
    { ticker: 'SOL', type: 'CRYPTO', currentPrice: 100, name: 'Solana' },
    { ticker: 'AAPL', type: 'STOCK', currentPrice: 100 },
  ]);
});

/** Usuario con 10 SOL desde el 1 de marzo y atajos para llamar a la API en su nombre */
async function setup() {
  const { user, authHeaders: headers } = await createTestUser();
  await db.insert(transactions).values({
    userId: user.id, assetTicker: 'SOL', type: 'BUY', quantity: 10, pricePerUnit: 50, fees: 0, date: new Date('2026-03-01'), createdAt: new Date(),
  });
  const send = (handler, path, method, body, id) =>
    call(handler, path, { method, headers, body }, id === undefined ? undefined : { id: String(id) });
  return {
    user,
    headers,
    stake: (amountStaked, startDate = '2026-03-02', extra = {}) =>
      send(addMovement, '/api/staking', 'POST', { assetTicker: 'SOL', amountStaked, manualApy: 6, startDate, ...extra }),
    move: (type, body) => send(addMovement, '/api/staking', 'POST', { type, assetTicker: 'SOL', ...body }),
    edit: (id, body) => send(updateMovement, `/api/staking/${id}`, 'PUT', body, id),
    remove: (id) => send(deleteMovement, `/api/staking/${id}`, 'DELETE', undefined, id),
    sell: (quantity, date, staking) =>
      send(createTransaction, '/api/transactions', 'POST', { ticker: 'SOL', type: 'SELL', assetType: 'CRYPTO', quantity, pricePerUnit: 70, fees: 0, date, staking }),
    editTx: (id, body) => send(updateTransaction, `/api/transactions/${id}`, 'PUT', body, id),
    removeTx: (id) => send(deleteTransaction, `/api/transactions/${id}`, 'DELETE', undefined, id),
    get: async () => (await call(getStaking, '/api/staking', { headers })).json,
  };
}

const rewardTxs = () => query('SELECT id, quantity, date FROM transactions WHERE price_per_unit = 0');

describe('altas', () => {
  test('la segunda alta se suma al staking abierto', async () => {
    const api = await setup();
    const first = await api.stake(4);
    expect(first.status).toBe(201);
    expect(first.json.action).toBe('created');
    expect((await api.stake(6, '2026-04-01')).json.action).toBe('updated');

    const { stakings, summary } = await api.get();
    expect(stakings).toHaveLength(1);
    expect(stakings[0]).toMatchObject({ amount: 10, stakeCount: 2, isOpen: true });
    expect(summary.stakedPercentage).toBe(100);
    expect(summary.ownedByTicker[0]).toMatchObject({ quantity: 10, staked: 10, available: 0 });
  });

  test('estima al día, al mes y al año, y simula con toda la cartera al 6 %', async () => {
    const api = await setup();
    await db.insert(transactions).values({
      userId: api.user.id, assetTicker: 'AAPL', type: 'BUY', quantity: 5, pricePerUnit: 90, fees: 0, date: new Date('2026-03-01'), createdAt: new Date(),
    });
    await api.stake(4, '2026-03-02', { manualApy: 5 });
    const { estimatedUsd, simulation } = (await api.get()).summary;
    expect(estimatedUsd.year).toBeCloseTo(20, 9); // 400 $ al 5 %
    expect(400 * (1 + estimatedUsd.month / 400) ** 12).toBeCloseTo(420, 9);
    expect(400 * (1 + estimatedUsd.day / 400) ** 365).toBeCloseTo(420, 9);
    expect(simulation).toMatchObject({ apy: 6, baseUsd: 1500 }); // 10 SOL + 5 AAPL a 100 $
    expect(simulation.year).toBeCloseTo(90, 9);
  });

  test('no se puede poner más de lo que hay libre, ni antes de haberlo comprado', async () => {
    const api = await setup();
    await api.stake(6);
    const tooMuch = await api.stake(6);
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.json.error).toBe('No puedes poner en staking más de 4 SOL en esa fecha');
    expect((await api.stake(4)).status).toBe(201);
    expect((await api.stake(1)).json.error).toMatch(/No tienes balance disponible de SOL/);
    expect((await (await setup()).stake(5, '2026-02-01')).json.error).toMatch(/No tienes balance disponible de SOL/);
  });

  test('un staking que ya terminó se apunta con su fecha de retirada', async () => {
    const api = await setup();
    await api.sell(10, '2026-05-01');
    expect((await api.stake(10)).json.error).toMatch(/indica también cuándo lo retiraste/);
    expect((await api.stake(10, '2026-03-02', { withdrawnDate: '2026-02-01' })).status).toBe(400);
    expect((await api.stake(10, '2026-03-02', { withdrawnDate: '2026-04-30' })).status).toBe(201);
    expect((await api.get()).stakings[0]).toMatchObject({ isOpen: false, rewardPending: true });
  });

  test('solo criptos que existan y con sesión', async () => {
    const api = await setup();
    expect((await api.stake(1, '2026-03-02', { assetTicker: 'AAPL' })).json.error).toMatch(/CRYPTO/);
    expect((await api.stake(1, '2026-03-02', { assetTicker: 'ZZZ' })).json.error).toBe('El activo no existe');
    expect((await api.move('OTRO', {})).status).toBe(400);
    expect((await call(addMovement, '/api/staking', { method: 'POST', body: {} })).status).toBe(401);
  });
});

describe('recompensas', () => {
  test('entra en cartera a coste 0, se queda en staking y da el APY real', async () => {
    const api = await setup();
    await api.stake(10, '2026-03-02');
    const { status } = await api.move('REWARD', { amount: 0.1, date: '2026-06-10' });
    expect(status).toBe(201);

    const { stakings, summary } = await api.get();
    expect(stakings[0].amount).toBeCloseTo(10.1, 9);
    expect(stakings[0].realApy).toBeCloseTo((1.01 ** 3.65 - 1) * 100, 6); // un 1 % en 100 días, compuesto a un año
    expect(summary.ownedByTicker[0]).toMatchObject({ quantity: 10.1, staked: 10.1, available: 0, rewardsNoted: 0.1 });
    expect(await rewardTxs()).toHaveLength(1);
  });

  test('con el total del bróker se resta lo ya apuntado en stakings anteriores', async () => {
    const api = await setup();
    await api.stake(10, '2026-03-02');
    await api.move('REWARD', { amount: 0.67, date: '2026-04-01' });
    await api.move('UNSTAKE', { all: true, date: '2026-04-01' });
    await api.stake(5, '2026-05-01');

    const { json } = await api.move('REWARD', { brokerTotal: 0.763229, date: '2026-06-01' });
    expect(json.rewardAmount).toBeCloseTo(0.093229, 9);
    const { stakings } = await api.get();
    expect(stakings.map((s) => s.rewards)).toEqual([0.093229, 0.67]);

    const repeated = await api.move('REWARD', { brokerTotal: 0.763229, date: '2026-06-01' });
    expect(repeated.status).toBe(400);
    expect(repeated.json.error).toMatch(/0,763229 SOL/);
  });

  test('al retirar, los beneficios totales del bróker apuntan la recompensa que falta', async () => {
    const api = await setup();
    await api.stake(10);
    await api.move('REWARD', { amount: 0.1, date: '2026-04-01' });
    expect((await api.move('UNSTAKE', { all: true, date: '2026-05-01', brokerTotal: 0.05 })).json.error).toMatch(/menores que los 0,1 SOL/);
    expect((await api.move('UNSTAKE', { amount: 4, date: '2026-05-01', brokerTotal: 0.1 })).status).toBe(201);
    expect(await rewardTxs()).toHaveLength(1); // ya estaba todo apuntado
    expect((await api.move('UNSTAKE', { all: true, date: '2026-06-01', brokerTotal: '0.25' })).status).toBe(201);

    const { stakings, summary } = await api.get();
    expect(stakings[0]).toMatchObject({ isOpen: false, rewards: 0.25, stakedIn: 10 });
    expect(stakings[0].movements.at(-1).quantity).toBeCloseTo(-6.25, 8);
    expect(summary.ownedByTicker[0]).toMatchObject({ quantity: 10.25, staked: 0 });

    // La última recompensa llega con el staking ya cerrado
    await api.move('REWARD', { brokerTotal: 0.26, date: '2026-06-03' });
    expect((await api.get()).stakings[0].rewards).toBeCloseTo(0.26, 9);
  });

  test('«no hubo» no crea transacción', async () => {
    const api = await setup();
    await api.stake(10);
    await api.move('UNSTAKE', { all: true, date: '2026-04-01' });
    expect((await api.get()).stakings[0].rewardPending).toBe(true);
    await api.move('REWARD', { none: true, date: '2026-04-01' });
    expect((await api.get()).stakings[0].rewardPending).toBe(false);
    expect(await rewardTxs()).toHaveLength(0);
  });

  test('recompensa y transacción son la misma cosa: corregir o borrar una cambia la otra', async () => {
    const api = await setup();
    await api.stake(10);
    const { json } = await api.move('REWARD', { amount: 0.1, date: '2026-04-01' });

    await api.edit(json.movementId, { amount: 0.2, date: '2026-04-02' });
    let [tx] = await rewardTxs();
    expect(Number(tx.quantity)).toBe(0.2);
    expect(Number(tx.date)).toBe(Date.UTC(2026, 3, 2) / 1000);

    expect((await api.editTx(tx.id, { quantity: 0.3, pricePerUnit: 0 })).status).toBe(200);
    expect((await api.get()).stakings[0].rewards).toBe(0.3);
    expect((await api.editTx(tx.id, { type: 'SELL' })).status).toBe(400);

    await api.removeTx(tx.id);
    expect((await api.get()).stakings[0].rewards).toBe(0);

    const again = await api.move('REWARD', { amount: 0.1, date: '2026-04-01' });
    await api.remove(again.json.movementId);
    expect(await rewardTxs()).toHaveLength(0);
  });

  test('sin staking en esa fecha no se puede apuntar', async () => {
    const api = await setup();
    expect((await api.move('REWARD', { amount: 0.1, date: '2026-04-01' })).json.error).toMatch(/no tenías SOL en staking/);
    expect(await rewardTxs()).toHaveLength(0);
  });
});

describe('ventas', () => {
  test('vender lo que está en staking exige decir cuánto se ha sacado', async () => {
    const api = await setup();
    await api.stake(8);
    expect((await api.sell(2, '2026-05-01')).status).toBe(201);

    const blocked = await api.sell(3, '2026-05-02');
    expect(blocked.status).toBe(400);
    expect(blocked.json.error).toBe('Para vender 3 SOL tienes que sacar del staking al menos 3');
    expect(await query("SELECT id FROM transactions WHERE type = 'SELL'")).toHaveLength(1);

    expect((await api.sell(3, '2026-05-02', { withdraw: 'AMOUNT', amount: 3 })).status).toBe(201);
    const { stakings } = await api.get();
    expect(stakings[0].amount).toBe(5);
    expect(stakings[0].movements.at(-1)).toMatchObject({ type: 'UNSTAKE', quantity: -3, saleQuantity: 3 });
  });

  test('se puede sacar todo y vender en varias veces', async () => {
    const api = await setup();
    await api.stake(10);
    await api.sell(4, '2026-05-01', { withdraw: 'ALL' });
    expect((await api.sell(6, '2026-05-10')).status).toBe(201);
    expect((await api.get()).stakings[0]).toMatchObject({ isOpen: false, rewardPending: true });
  });

  test('vender también la recompensa la apunta en el mismo paso', async () => {
    const api = await setup();
    await api.stake(10);
    expect((await api.sell(10.05, '2026-05-01', { withdraw: 'ALL' })).json.error).toMatch(/solo tienes 10$/);
    expect((await api.sell(10.05, '2026-05-01', { withdraw: 'ALL', reward: 0.05 })).status).toBe(201);

    const { stakings, summary } = await api.get();
    expect(stakings[0]).toMatchObject({ isOpen: false, rewards: 0.05 });
    expect(summary.ownedByTicker).toEqual([]);
  });

  test('la recompensa no sale de la sección de staking hasta que se retira algo', async () => {
    const api = await setup();
    const list = async () => (await call(listTransactions, '/api/transactions', { headers: api.headers })).json;
    const rows = async () => (await list()).transactions.map((tx) => [tx.type, tx.quantity, tx.gainLoss]);
    const position = async () => (await call(getStats, '/api/dashboard/stats', { headers: api.headers })).json.stockDistribution[0].quantity;

    await api.stake(6);
    await api.move('REWARD', { amount: 0.1, date: '2026-04-01' });
    await api.sell(4, '2026-05-01'); // de lo que estaba libre

    expect(await rows()).toEqual([['SELL', 4, 80], ['BUY', 10, null]]); // 4 × (70 − 50), sin la recompensa
    expect((await list()).total).toBe(2);
    expect(await position()).toBe(6);
    expect((await api.get()).stakings[0].rewards).toBe(0.1);

    // Al sacar una parte se recoge: aparece, y esa venta se la lleva (0,1 a coste 0 y 1,9 a 50)
    await api.sell(2, '2026-05-02', { withdraw: 'AMOUNT', amount: 2 });
    const [sale, , reward] = await rows();
    expect(sale[2]).toBeCloseTo(45, 9);
    expect(reward).toEqual(['BUY', 0.1, null]);
    expect((await list()).total).toBe(4);
    expect(await position()).toBeCloseTo(4.1, 9);
  });

  test('al vender, los beneficios totales restan los de stakings anteriores', async () => {
    const api = await setup();
    await api.stake(10, '2026-03-02');
    await api.move('UNSTAKE', { all: true, date: '2026-04-01', brokerTotal: 0.5 });
    await api.stake(10.5, '2026-04-10');
    expect((await api.sell(10.7, '2026-05-01', { withdraw: 'ALL', brokerTotal: 0.4 })).status).toBe(400);
    expect((await api.sell(10.7, '2026-05-01', { withdraw: 'ALL', brokerTotal: 0.7 })).status).toBe(201);

    const { stakings, summary } = await api.get();
    expect(stakings[0].rewards).toBeCloseTo(0.2, 9);
    expect(stakings[1].rewards).toBe(0.5);
    expect(summary.ownedByTicker).toEqual([]);
  });

  test('una recompensa apuntada después de la venta, con la misma fecha, cuenta antes que ella', async () => {
    const api = await setup();
    await api.stake(10);
    await api.sell(10, '2026-05-01', { withdraw: 'ALL' });
    await api.move('REWARD', { amount: 0.05, date: '2026-05-01' });
    expect((await api.sell(0.05, '2026-05-02')).status).toBe(201);
    expect((await api.get()).stakings[0]).toMatchObject({ isOpen: false, rewards: 0.05 });
  });

  test('editar o borrar la venta arrastra su retirada', async () => {
    const api = await setup();
    await api.stake(10);
    const { json } = await api.sell(4, '2026-05-01', { withdraw: 'AMOUNT', amount: 4 });

    await api.editTx(json.transactionId, { quantity: 5, date: '2026-05-03' });
    let [staking] = (await api.get()).stakings;
    expect(staking.amount).toBe(5);
    expect(staking.movements.at(-1).date).toBe('2026-05-03T00:00:00.000Z');

    await api.removeTx(json.transactionId);
    [staking] = (await api.get()).stakings;
    expect(staking.amount).toBe(10);
  });
});

describe('correcciones', () => {
  test('no se puede borrar la compra ni el alta de lo que sigue en uso', async () => {
    const api = await setup();
    const { json } = await api.stake(10);
    const [purchase] = await query("SELECT id FROM transactions WHERE type = 'BUY'");
    expect((await api.removeTx(purchase.id)).status).toBe(400);
    expect(await query('SELECT id FROM transactions')).toHaveLength(1);

    await api.move('UNSTAKE', { amount: 4, date: '2026-04-01' });
    expect((await api.remove(json.movementId)).status).toBe(400);
    expect((await api.edit(json.movementId, { amountStaked: 3, manualApy: 6, startDate: '2026-03-02' })).json.error).toMatch(/más SOL del que había/);
    expect((await api.edit(json.movementId, { amountStaked: 8, manualApy: 5, startDate: '2026-03-02' })).status).toBe(200);
    expect((await api.get()).stakings[0]).toMatchObject({ amount: 4, apy: 5 });
  });

  test('retirar más de lo que hay, movimientos ajenos e ids inválidos', async () => {
    const api = await setup();
    const { json } = await api.stake(5);
    expect((await api.move('UNSTAKE', { amount: 6, date: '2026-04-01' })).status).toBe(400);

    const other = await setup();
    expect((await other.remove(json.movementId)).status).toBe(404);
    expect((await other.edit(json.movementId, {})).status).toBe(404);
    expect((await api.remove('abc')).status).toBe(400);
  });

  test('sin datos devuelve listas vacías', async () => {
    const { authHeaders } = await createTestUser();
    const { json } = await call(getStaking, '/api/staking', { headers: authHeaders });
    expect(json.stakings).toEqual([]);
    expect(json.summary.stakedPercentage).toBe(0);
  });
});
