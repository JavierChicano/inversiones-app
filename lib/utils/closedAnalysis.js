/**
 * Análisis de cierres (ventas y CFD) a partir de las posiciones de /api/analytics/closed-positions.
 */
import { toMonthKey } from './contributions.js';

const sumBy = (items, pick) => items.reduce((sum, item) => sum + (Number(pick(item)) || 0), 0);

/** Todos los cierres en una lista, cada uno con su activo */
export function flattenTrades(positions = []) {
  return positions.flatMap(({ ticker, type, trades = [] }) => trades.map((trade) => ({ ...trade, ticker, type })));
}

/**
 * Lo que suman los cierres con ganancia y lo que se llevan los que acabaron en pérdida.
 * @returns {{ gained: number, lost: number, winners: number, losers: number, avgWin: number,
 *   avgLoss: number, lostShare: number }} `lost` y `avgLoss`, en positivo; `lostShare`: % de lo ganado
 */
export function gainsAgainstLosses(trades = []) {
  const winning = trades.filter(({ gainLoss }) => gainLoss > 0);
  const losing = trades.filter(({ gainLoss }) => gainLoss < 0);
  const gained = sumBy(winning, ({ gainLoss }) => gainLoss);
  const lost = -sumBy(losing, ({ gainLoss }) => gainLoss) || 0;

  return {
    gained,
    lost,
    winners: winning.length,
    losers: losing.length,
    avgWin: winning.length > 0 ? gained / winning.length : 0,
    avgLoss: losing.length > 0 ? lost / losing.length : 0,
    lostShare: gained > 0 ? (lost / gained) * 100 : 0,
  };
}

/**
 * Años con cierres, del más reciente al más antiguo, con sus doce meses.
 * @returns {Array<{ year: number, gainLoss: number, months: Array<{ key: string, gainLoss: number, count: number }> }>}
 */
export function gainsCalendar(trades = []) {
  const byMonth = Map.groupBy(trades, ({ date }) => toMonthKey(date));
  const years = [...new Set([...byMonth.keys()].map((key) => Number(key.slice(0, 4))))].sort((a, b) => b - a);

  return years.map((year) => {
    const months = Array.from({ length: 12 }, (_, index) => {
      const key = `${year}-${String(index + 1).padStart(2, '0')}`;
      const ofMonth = byMonth.get(key) ?? [];
      return { key, gainLoss: sumBy(ofMonth, ({ gainLoss }) => gainLoss), count: ofMonth.length };
    });
    return { year, gainLoss: sumBy(months, ({ gainLoss }) => gainLoss), months };
  });
}

/** Cierres por activo, de mejor a peor resultado */
export function groupByAsset(trades = []) {
  return [...Map.groupBy(trades, ({ ticker }) => ticker)]
    .map(([ticker, ofAsset]) => {
      const invested = sumBy(ofAsset, (trade) => trade.invested);
      const gainLoss = sumBy(ofAsset, (trade) => trade.gainLoss);
      return {
        ticker,
        type: ofAsset[0].type,
        trades: ofAsset,
        leveragedCount: ofAsset.filter(({ leveraged }) => leveraged).length,
        invested,
        revenue: sumBy(ofAsset, (trade) => trade.revenue),
        gainLoss,
        roi: invested > 0 ? (gainLoss / invested) * 100 : 0,
        avgHoldingDays: sumBy(ofAsset, (trade) => trade.holdingDays) / ofAsset.length,
      };
    })
    .sort((a, b) => b.gainLoss - a.gainLoss);
}
