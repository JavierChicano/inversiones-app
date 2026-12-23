/** Aspecto y utilidades que comparten el gráfico de valor y el de «Frente a <año pasado>» */
export const VALUE_COLOR = '#338ced';
export const INVESTED_COLOR = '#8b8b93';
export const CARD_COLOR = '#111113';
/** Trazo y hueco, en píxeles: la línea gris va discontinua y la azul, continua */
export const SECOND_LINE_DASH = [6, 4];
/** Muestra de la línea gris en la leyenda y el tooltip, de 13 px */
export const SECOND_LINE_SWATCH = `linear-gradient(to right, ${INVESTED_COLOR} 5px, transparent 5px 8px, ${INVESTED_COLOR} 8px)`;
/** Puntos y rótulos, por encima de las líneas y de la guía vertical (z 50 en ECharts) */
export const OVERLAY_Z = 60;

/** Índice de la fecha más cercana a `targetTs` en una lista ordenada; -1 si está vacía */
export function findNearestIndex(sortedTimestamps, targetTs) {
  if (!sortedTimestamps.length) return -1;

  let left = 0;
  let right = sortedTimestamps.length - 1;

  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (sortedTimestamps[mid] < targetTs) {
      left = mid + 1;
    } else {
      right = mid;
    }
  }

  if (left === 0) return 0;
  const prev = left - 1;
  return Math.abs(sortedTimestamps[left] - targetTs) < Math.abs(sortedTimestamps[prev] - targetTs) ? left : prev;
}
