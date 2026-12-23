/** Alto mínimo de una barra: la posición que menos se mueve también tiene que verse */
const MIN_BAR = 3;

/**
 * Barras de "Resultado por posición": de la que más gana a la que más pierde, todas a la misma
 * escala. La línea del cero se coloca según cuánto sitio piden las ganancias y las pérdidas, así
 * que el alto se aprovecha entero aunque solo haya de un tipo.
 *
 * @param {Array<{ ticker: string, gainLoss: number }>} positions
 * @param {number} height - alto disponible en píxeles
 * @returns {{ zero: number, bars: Array<{ position: object, top: number, height: number }> }}
 *   `zero` y `top` se miden desde arriba
 */
export function layoutPositionBars(positions, height) {
  const resultOf = (position) => Number(position.gainLoss) || 0;
  const sorted = [...positions].sort((a, b) => resultOf(b) - resultOf(a) || a.ticker.localeCompare(b.ticker));

  const gain = Math.max(0, ...sorted.map(resultOf));
  const loss = Math.max(0, ...sorted.map((position) => -resultOf(position)));
  const total = gain + loss;
  if (total === 0) {
    return { zero: height / 2, bars: sorted.map((position) => ({ position, top: height / 2, height: 0 })) };
  }

  // Cada lado con barras tiene, como poco, el sitio de la barra mínima
  const low = gain > 0 ? MIN_BAR : 0;
  const high = height - (loss > 0 ? MIN_BAR : 0);
  const zero = Math.min(high, Math.max(low, (gain / total) * height));

  return {
    zero,
    bars: sorted.map((position) => {
      const result = resultOf(position);
      if (result === 0) return { position, top: zero, height: 0 };
      const room = result > 0 ? zero : height - zero;
      const bar = Math.min(room, Math.max(MIN_BAR, (Math.abs(result) / total) * height));
      return { position, top: result > 0 ? zero - bar : zero, height: bar };
    }),
  };
}
