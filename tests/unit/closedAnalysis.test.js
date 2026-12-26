import { describe, expect, test } from 'bun:test';
import { flattenTrades, gainsAgainstLosses, gainsCalendar, groupByAsset } from '@/lib/utils/closedAnalysis';

const trade = (date, gainLoss, invested = 100, extra = {}) => ({ date, gainLoss, invested, revenue: invested + gainLoss, holdingDays: 10, ...extra });
const trades = flattenTrades([
  { ticker: 'SOL', type: 'CRYPTO', trades: [trade('2026-08-27T12:00:00Z', 30), trade('2025-12-02T12:00:00Z', 10, 100, { holdingDays: 20 })] },
  { ticker: 'NFLX', type: 'STOCK', trades: [trade('2026-08-02T12:00:00Z', -80, 200, { leveraged: true })] },
]);

describe('closedAnalysis', () => {
  test('separa lo ganado de lo perdido y dice qué parte se llevan las pérdidas', () => {
    expect(gainsAgainstLosses(trades)).toEqual({ gained: 40, lost: 80, winners: 2, losers: 1, avgWin: 20, avgLoss: 80, lostShare: 200 });
    expect(gainsAgainstLosses([trade('2026-01-01', 5)])).toMatchObject({ lost: 0, losers: 0, avgLoss: 0, lostShare: 0 });
    expect(gainsAgainstLosses([])).toMatchObject({ gained: 0, lost: 0, lostShare: 0 });
  });

  test('el calendario trae los doce meses de cada año con cierres, el último primero', () => {
    const years = gainsCalendar(trades);
    expect(years.map(({ year, gainLoss, months }) => [year, gainLoss, months.length])).toEqual([[2026, -50, 12], [2025, 10, 12]]);
    expect(years[0].months[7]).toEqual({ key: '2026-08', gainLoss: -50, count: 2 });
    expect(years[0].months[0]).toEqual({ key: '2026-01', gainLoss: 0, count: 0 });
  });

  test('agrupa por activo de mejor a peor, con el ROI sobre lo comprado', () => {
    const groups = groupByAsset(trades);
    expect(groups.map(({ ticker, gainLoss, roi, avgHoldingDays, leveragedCount }) => [ticker, gainLoss, roi, avgHoldingDays, leveragedCount]))
      .toEqual([['SOL', 40, 20, 15, 0], ['NFLX', -80, -40, 10, 1]]);
    expect(groups[0]).toMatchObject({ type: 'CRYPTO', invested: 200, revenue: 240 });
  });
});
