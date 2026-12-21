import { formatQuantity } from './formatters.js';

/**
 * Formatea una cantidad de activo para los mensajes de validación, en formato español: hasta 8
 * decimales (precisión de las criptomonedas) y sin ceros sobrantes. Ej.: 10 → "10", 0.5 → "0,5".
 * @param {number} quantity
 * @returns {string}
 */
export function formatCoverageQuantity(quantity) {
  return formatQuantity(quantity, { minimumFractionDigits: 0, maximumFractionDigits: 8 });
}
