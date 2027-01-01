/** Piezas que comparten el motor de cartera y el libro de staking */

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Tolerancia para considerar una cantidad como cero. Las cantidades fraccionarias (8 decimales)
 * acumulan errores de coma flotante al sumar/restar, y una posición vendida por completo puede
 * quedar con un residuo del orden de 1e-15 que haría que siguiera apareciendo como abierta.
 */
export const QUANTITY_EPSILON = 1e-8;

/** Devuelve 0 si la cantidad es despreciable (|q| < QUANTITY_EPSILON); si no, la cantidad tal cual */
export function normalizeQuantity(quantity) {
  return Math.abs(quantity) < QUANTITY_EPSILON ? 0 : quantity;
}

/** @param {*} value @returns {number} timestamp en ms (0 si la fecha no es válida) */
export function toTime(value) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}
