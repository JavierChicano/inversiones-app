/**
 * Formatea una cantidad de activo para los mensajes de validación: hasta 8 decimales
 * (precisión de las criptomonedas) y sin ceros sobrantes. Ej.: 10 → "10", 0.5 → "0.5".
 * @param {number} quantity
 * @returns {string}
 */
export function formatCoverageQuantity(quantity) {
  const value = Number(quantity);
  if (!Number.isFinite(value)) return '0';

  const fixed = value.toFixed(8);
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/[.]$/, '') : fixed;
}
