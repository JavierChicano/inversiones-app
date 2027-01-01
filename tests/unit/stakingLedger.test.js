import { describe, expect, test } from 'bun:test';
import { buildTickerLedger, rewardsUntil } from '@/lib/utils/stakingLedger';

let id = 0;
const d = (text) => new Date(text.length > 10 ? `${text}Z` : `${text}T00:00:00Z`);
const buy = (date, quantity) => ({ id: ++id, type: 'BUY', quantity, date: d(date) });
const sell = (date, quantity) => ({ id: ++id, type: 'SELL', quantity, date: d(date) });
const stake = (date, amount, apy = 6) => ({ id: ++id, eventType: 'STAKE', principalAmount: amount, apy, eventDate: d(date) });
const unstake = (date, amount) => ({ id: ++id, eventType: 'UNSTAKE', principalAmount: amount ?? 0, withdrawAll: amount === undefined, eventDate: d(date) });
const reward = (date, amount) => ({ id: ++id, eventType: 'REWARD', principalAmount: 0, rewardAmount: amount, eventDate: d(date) });
const ledger = (transactions, events, now = '2026-12-31') => buildTickerLedger({ transactions, events, now: d(now) });

describe('buildTickerLedger', () => {
  test('las altas siguientes se suman al staking abierto', () => {
    const result = ledger([buy('2026-01-01', 10)], [stake('2026-01-02', 4), stake('2026-02-01', 3, 5)]);
    expect(result.stakings).toHaveLength(1);
    expect(result.stakings[0]).toMatchObject({ isOpen: true, amount: 7, stakeCount: 2, apy: 5 });
    expect(result.stakings[0].movements.map((m) => m.balance)).toEqual([4, 7]);
    expect(result).toMatchObject({ held: 10, staked: 7, free: 3, excess: 0 });
  });

  test('una retirada parcial lo reduce; al llegar a cero se cierra y la siguiente alta abre otro', () => {
    const { stakings } = ledger(
      [buy('2026-01-01', 10)],
      [stake('2026-01-02', 10), unstake('2026-02-01', 4), unstake('2026-03-01'), stake('2026-04-01', 5)]
    );
    expect(stakings.map((s) => [s.isOpen, s.amount])).toEqual([[false, 0], [true, 5]]);
    expect(stakings[0].movements.map((m) => m.quantity)).toEqual([10, -4, -6]);
  });

  test('el APY real es el que, con interés compuesto, habría dado justo esas recompensas', () => {
    // Sobre lo puesto: 0,1 con 10 monedas en 100 días es un 1 %, y compuesto a un año, 1,01^3,65
    const simple = ledger([buy('2026-01-01', 11)], [stake('2026-01-01', 10), reward('2026-04-11', 0.1)]).stakings[0];
    expect(simple.realApy).toBeCloseTo((1.01 ** 3.65 - 1) * 100, 6);

    // 10 monedas 200 días menos 5 que salen a los 100: con x = lo que crece en 100 días, 10x² − 5x = 5,15
    const { stakings } = ledger(
      [buy('2026-01-01', 11)],
      [stake('2026-01-01', 10), unstake('2026-04-11', 5), reward('2026-07-20', 0.15), unstake('2026-07-20')]
    );
    expect(stakings[0].realApy).toBeCloseTo((((5 + Math.sqrt(231)) / 20) ** 3.65 - 1) * 100, 6);
  });

  test('si da justo lo estimado, el APY real es el estimado, haya o no altas y recompensas en medio', () => {
    const coins = [buy('2025-01-01', 30)];
    const stakes = [stake('2025-12-31', 10, 10), stake('2026-07-01', 10, 10)];
    const estimated = ledger(coins, stakes).stakings[0].estimatedReward;
    expect(ledger(coins, [...stakes, reward('2026-12-31', estimated)]).stakings[0].realApy).toBeCloseTo(10, 6);

    // Apuntar una parte antes no lo cambia: se queda dentro y rinde, que es el interés compuesto
    const early = 10 * (1.1 ** (90 / 365) - 1);
    const split = [...stakes, reward('2026-03-31', early), reward('2026-12-31', estimated - early)];
    expect(ledger(coins, split).stakings[0].realApy).toBeCloseTo(10, 6);
  });

  test('las recompensas se quedan dentro y salen al retirarlo todo', () => {
    const result = ledger([buy('2026-01-01', 10), buy('2026-02-01', 0.1)], [stake('2026-01-01', 10), reward('2026-02-01', 0.1)]);
    expect(result.staked).toBeCloseTo(10.1, 9);
    expect(result.free).toBe(0);
  });

  test('una recompensa está sin recoger hasta que se retira algo, aunque sea una parte', () => {
    const first = buy('2026-02-01', 0.1);
    const second = buy('2026-04-10', 0.05);
    const free = sell('2026-03-01', 2);
    const withdrawn = sell('2026-04-01', 3);
    const later = sell('2026-05-01', 1);
    const result = ledger(
      [buy('2026-01-01', 16), first, second, free, withdrawn, later],
      [
        stake('2026-01-01', 10),
        { ...reward('2026-02-01', 0.1), transactionId: first.id },
        unstake('2026-04-01', 3),
        { ...reward('2026-04-10', 0.05), transactionId: second.id },
      ]
    );
    expect(result.uncollectedAtSale.get(free.id)).toEqual(new Set([first.id]));
    expect(result.uncollectedAtSale.has(withdrawn.id)).toBe(false); // la retirada de ese día la recoge
    expect(result.uncollectedAtSale.get(later.id)).toEqual(new Set([second.id]));
    expect(result.uncollected).toEqual(new Set([second.id]));
  });

  test('la que llega con el staking ya cerrado no queda sin recoger', () => {
    const coin = buy('2026-02-03', 0.05);
    const events = [stake('2026-01-01', 10), unstake('2026-02-01'), { ...reward('2026-02-03', 0.05), transactionId: coin.id }];
    expect(ledger([buy('2026-01-01', 10), coin], events).uncollected.size).toBe(0);
  });

  test('una recompensa que llega después de retirar es del staking recién cerrado', () => {
    const { stakings, orphans } = ledger([buy('2026-01-01', 10)], [stake('2026-01-01', 10), unstake('2026-02-01'), reward('2026-02-03', 0.05)]);
    expect(orphans).toBe(0);
    expect(stakings[0]).toMatchObject({ isOpen: false, rewards: 0.05, rewardPending: false });
    expect(stakings[0].realApy).toBeCloseTo((1.005 ** (365 / 31) - 1) * 100, 6);
  });

  test('cerrado sin recompensa queda por apuntar; con «no hubo», no', () => {
    const events = [stake('2026-01-01', 10), unstake('2026-02-01')];
    expect(ledger([buy('2026-01-01', 10)], events).stakings[0]).toMatchObject({ rewardPending: true, realApy: null });
    expect(ledger([buy('2026-01-01', 10)], [...events, reward('2026-02-01', 0)]).stakings[0]).toMatchObject({ rewardPending: false, realApy: null });
  });

  test('la estimación cuenta desde la última recompensa', () => {
    const { stakings } = ledger([buy('2026-01-01', 11)], [stake('2026-01-01', 10, 10), reward('2026-03-01', 0)], '2026-03-11');
    expect(stakings[0].estimatedReward).toBeCloseTo(10 * (1.1 ** (10 / 365) - 1), 9);
  });

  test('la estimación es interés compuesto: en un año da justo el APY, haya o no altas en medio', () => {
    const coins = [buy('2025-01-01', 30)];
    expect(ledger(coins, [stake('2025-12-31', 10, 10)]).stakings[0].estimatedReward).toBeCloseTo(1, 9);
    const twoStakes = ledger(coins, [stake('2025-12-31', 10, 10), stake('2026-07-01', 10, 10)]).stakings[0];
    expect(twoStakes.estimatedReward).toBeCloseTo(1 + 10 * (1.1 ** (183 / 365) - 1), 9);
  });

  test('mide lo que hay en staking de más, los movimientos sueltos y lo retirado de más', () => {
    expect(ledger([buy('2026-01-01', 10), sell('2026-02-01', 6)], [stake('2026-01-01', 10)]).excess).toBeCloseTo(6, 9);
    expect(ledger([buy('2026-02-01', 10)], [stake('2026-01-01', 10)]).excess).toBe(10);
    expect(ledger([], [unstake('2026-01-01', 1), reward('2026-01-01', 1)]).orphans).toBe(2);
    expect(ledger([buy('2026-01-01', 10)], [stake('2026-01-01', 5), unstake('2026-02-01', 6)]).overdrawn).toBeCloseTo(1, 9);
  });

  test('el mismo día cuenta lo que entra antes que lo que sale, se registre en el orden que se registre', () => {
    const sale = sell('2026-02-01', 10.1);
    const result = ledger(
      [sale, buy('2026-01-01', 10), buy('2026-02-01', 0.1)],
      [unstake('2026-02-01'), stake('2026-01-01', 10), reward('2026-02-01', 0.1)]
    );
    expect(result).toMatchObject({ excess: 0, orphans: 0, staked: 0 });
    expect(result.held).toBeCloseTo(0, 9);
    expect(result.stakings).toHaveLength(1);
  });
});

test('rewardsUntil suma hasta el final del día y puede dejar fuera una', () => {
  const list = [reward('2026-01-01', 1), reward('2026-02-01T18:00:00', 2), reward('2026-03-01', 4)];
  expect(rewardsUntil(list, d('2026-02-01'))).toBe(3);
  expect(rewardsUntil(list, d('2026-03-01'), list[0].id)).toBe(6);
});
