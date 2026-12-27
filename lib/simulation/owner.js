/**
 * La cartera real de quien lleva la simulación, como referencia frente a los modelos.
 *
 * Su cartera es mucho mayor que los 1.000 $ de cada modelo, así que no se comparan importes: se
 * toma su rendimiento de la semana en porcentaje (el mismo «rendimiento del periodo» del panel,
 * que no cuenta el dinero aportado ni retirado) y se aplica a una cuenta de 1.000 $.
 *
 * El periodo de una semana va de la apertura de su primera sesión al cierre de la última. Entre
 * dos semanas seguidas no se corta: la cartera real no se vende el viernes, así que la segunda
 * empieza donde acabó la primera y el fin de semana cuenta (igual que en el índice).
 */

import { periodPerformance } from '../utils/periodPerformance.js';
import { realizedGainAt } from '../utils/portfolio.js';
import { addDays } from './week.js';

const HOUR_MS = 3_600_000;

/** Tras el cierre se espera a la foto horaria siguiente: la de la hora en punto aún puede llevar precios de antes del cierre */
const CLOSE_MARGIN_MS = 1.5 * HOUR_MS;

/** Una foto de más de un día antes del inicio ya no es «cómo estaba la cartera al empezar» */
const START_TOLERANCE_MS = 24 * HOUR_MS;

/**
 * Instantes entre los que se mide la cartera real en cada semana que ya ha empezado.
 * @param {Array<{ weekStart: string, lockAt: number, closeAt: number }>} weeks - en orden
 * @param {number} now
 * @returns {Array<{ weekStart: string, from: number, to: number }>}
 */
export function ownerPeriods(weeks, now) {
  const periods = [];
  let previous = null;

  for (const week of weeks) {
    if (now < week.lockAt) continue;
    const follows = previous && addDays(previous.weekStart, 7) === week.weekStart;
    const period = { weekStart: week.weekStart, from: follows ? previous.to : week.lockAt, to: Math.min(now, week.closeAt + CLOSE_MARGIN_MS) };
    periods.push(period);
    previous = period;
  }
  return periods;
}

/**
 * Rendimiento de la cartera real en cada periodo, en %.
 * @param {Array<{ weekStart: string, from: number, to: number }>} periods
 * @param {Array<Object|null>} snapshots - dos por periodo (inicio y final), en el orden de `periods`
 * @param {Array} realizedTrades - de buildPortfolio: lo ganado con ventas cuenta en el periodo
 * @returns {Record<string, number|null>} por lunes de la semana; null si faltan datos
 */
export function ownerWeeklyPct(periods, snapshots, realizedTrades) {
  const result = {};

  periods.forEach((period, index) => {
    const start = snapshots[index * 2];
    const end = snapshots[index * 2 + 1];
    result[period.weekStart] = null;

    if (!start || !end || end.id === start.id) return;
    if (period.from - new Date(start.date).getTime() > START_TOLERANCE_MS) return;

    const [realizedStart, realizedEnd] = realizedGainAt(realizedTrades, [start.date, end.date]);
    const performance = periodPerformance([
      { value: start.totalValue, invested: start.totalInvested, realized: realizedStart },
      { value: end.totalValue, invested: end.totalInvested, realized: realizedEnd },
    ]);
    result[period.weekStart] = performance?.netGainPct ?? null;
  });

  return result;
}
