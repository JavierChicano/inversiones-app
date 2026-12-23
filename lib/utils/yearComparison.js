import { periodPerformance } from './periodPerformance';

/** Hueco que se admite al principio del periodo del año pasado; con más, no son las mismas fechas */
const START_TOLERANCE_MS = 36 * 60 * 60 * 1000;

/** Filas de la API (`progression`) como puntos, en orden y sin los que no tienen datos */
function toPoints(rows = []) {
  return rows
    .map((row) => ({ ts: new Date(row.date).getTime(), value: row.value, invested: row.invested, realized: row.realizedGain ?? 0 }))
    .filter((point) => Number.isFinite(point.ts) && Number.isFinite(point.value) && Number.isFinite(point.invested))
    .sort((a, b) => a.ts - b.ts);
}

/**
 * Rendimiento acumulado, en %, desde el primer punto y sin contar aportaciones. Cada punto es el
 * `periodPerformance` hasta él: el último coincide con el «rendimiento del periodo».
 * @param {Array<{ ts: number, value: number, invested: number, realized?: number }>} points
 * @returns {Array<{ ts: number, pct: number }>}
 */
export function performanceCurve(points) {
  return points
    .map((point, index) => ({
      ts: point.ts,
      pct: index === 0 ? 0 : (periodPerformance([points[0], point])?.netGainPct ?? null),
    }))
    .filter((point) => point.pct !== null);
}

/**
 * Compara un periodo con las mismas fechas del año anterior.
 *
 * @param {{ current: Array, previous: Array, rest?: Array }} series - filas `progression` de la API:
 *   el periodo, el mismo un año antes y cómo siguió después aquel año
 * @param {{ from: number, previousFrom: number }} range - inicio de cada periodo, en milisegundos
 * @returns {{ current: Array<{ ts: number, pct: number }>, previous: Array, rest: Array,
 *   currentPct: number|null, previousPct: number|null }} las series del año anterior llevan las
 *   fechas de este; vacías si entonces no había datos desde el principio del periodo
 */
export function buildYearComparison({ current, previous, rest = [] }, { from, previousFrom }) {
  const currentCurve = performanceCurve(toPoints(current));

  const before = toPoints(previous);
  const isComparable = before.length > 1 && before[0].ts - previousFrom <= START_TOLERANCE_MS;
  const cut = isComparable ? before[before.length - 1].ts : 0;
  const curve = isComparable
    ? performanceCurve([...before, ...toPoints(rest).filter((point) => point.ts > cut)])
    : [];
  const shifted = curve.map((point) => ({ ...point, ts: point.ts + (from - previousFrom) }));
  const last = curve.findLastIndex((point) => point.ts <= cut);

  return {
    current: currentCurve.length > 1 ? currentCurve : [],
    previous: shifted.slice(0, last + 1),
    // Empieza donde acaba la anterior, para que las dos líneas se toquen
    rest: last >= 0 && last < shifted.length - 1 ? shifted.slice(last) : [],
    currentPct: currentCurve.length > 1 ? currentCurve[currentCurve.length - 1].pct : null,
    previousPct: last > 0 ? curve[last].pct : null,
  };
}
