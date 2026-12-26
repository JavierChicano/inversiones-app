/**
 * Rendimiento de la cartera entre el primer y el último punto de una serie de progresión, sin
 * contar el dinero aportado o retirado. Lo comparten el gráfico de progresión y el resumen de la
 * Vista General, para que los dos den siempre la misma cifra.
 *
 * El resultado total en cada punto es la plusvalía latente (valor − coste) más lo ya realizado con
 * ventas. Medir solo la latente haría que una venta dentro del periodo invirtiera la cifra (vender
 * con ganancias la hundiría y vender con pérdidas la inflaría).
 *
 * @param {Array<{ value: number|null, invested: number|null, realized?: number }>} points - en
 *   orden cronológico y todos en la misma moneda; `realized` es el P&L realizado acumulado
 * @returns {{ netGain: number, netGainPct: number|null, capitalChange: number } | null} null si no
 *   hay al menos dos puntos con datos
 */
export function periodPerformance(points = []) {
  const valid = points.filter((point) => Number.isFinite(point.value) && Number.isFinite(point.invested));
  if (valid.length < 2) return null;

  const start = valid[0];
  const end = valid[valid.length - 1];
  const realizedOf = (point) => point.realized ?? 0;
  const totalAt = (point) => point.value - point.invested + realizedOf(point);
  const netGain = totalAt(end) - totalAt(start);

  // Dinero nuevo que ha entrado en el periodo: compras − importe de las ventas
  // (Δcoste abierto = compras − coste de lo vendido; importe de ventas = coste + realizado).
  const capitalChange = end.invested - start.invested - (realizedOf(end) - realizedOf(start));

  // Base del porcentaje: lo que valía la cartera al empezar más el capital nuevo aportado
  const base = start.value + Math.max(0, capitalChange);

  return { netGain, netGainPct: base > 0 ? (netGain / base) * 100 : null, capitalChange };
}

/**
 * Rendimiento acumulado (%) en cada punto de la serie, desde el 0 % del primero. El último valor
 * es el `netGainPct` de `periodPerformance` para la serie entera.
 * @param {Array<{ value: number|null, invested: number|null, realized?: number }>} points
 * @returns {number[]} un valor por punto con datos
 */
export function performanceSeries(points = []) {
  const valid = points.filter((point) => Number.isFinite(point.value) && Number.isFinite(point.invested));
  return valid.map((point, index) => (index === 0 ? 0 : (periodPerformance([valid[0], point])?.netGainPct ?? 0)));
}
