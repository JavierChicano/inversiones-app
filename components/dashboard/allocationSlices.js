/**
 * Colores de las porciones: la paleta C ("Eléctrica sin verdes") de la propuesta 3.2, elegida por el
 * usuario. Van en orden de asignación y no hay verdes ni rojos, que en la app son ganancia y pérdida.
 */
const SLICE_COLORS = [
  '#ff4fd8', // fucsia
  '#ffd60a', // amarillo
  '#00d4ff', // celeste
  '#2f5bff', // azul
  '#ffb48a', // melocotón
  '#b8660a', // ocre
  '#9333ea', // violeta
  '#ff7a00', // naranja
  '#0d9fb0', // petróleo
  '#c4b5fd', // lavanda
];
/** A partir de la undécima posición, las más pequeñas se juntan en "Otros" (gris neutro) */
const OTHERS = { name: 'Otros', color: '#71717a' };

/**
 * Porciones del anillo en orden alfabético de ticker, cada una con su color: el color sigue al
 * activo y no a su tamaño, así que no cambia cuando cambian los precios. Con más posiciones que
 * colores, las menores se agrupan en "Otros".
 * @param {Array<{ ticker: string, currentValue: number }>} positions
 * @returns {Array<{ name: string, value: number, color: string, isOthers: boolean }>}
 */
export function buildSlices(positions) {
  const bySize = positions.filter((item) => item.currentValue > 0).sort((a, b) => b.currentValue - a.currentValue);
  const named = bySize.slice(0, SLICE_COLORS.length).sort((a, b) => a.ticker.localeCompare(b.ticker));
  const rest = bySize.slice(SLICE_COLORS.length);

  const slices = named.map((item, index) => ({
    name: item.ticker,
    value: item.currentValue,
    color: SLICE_COLORS[index],
    isOthers: false,
  }));
  if (rest.length > 0) {
    slices.push({ ...OTHERS, value: rest.reduce((sum, item) => sum + item.currentValue, 0), isOthers: true });
  }
  return slices;
}
