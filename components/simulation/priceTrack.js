/**
 * Escala del «recorrido de precio» de una apuesta: una línea con el stop en un extremo, el objetivo
 * en el otro y, entre ellos, dónde están el precio y la entrada.
 *
 * Lo malo queda siempre a la izquierda y lo bueno a la derecha, sea la apuesta larga o corta: en un
 * corto el eje va al revés (el stop, que está por encima del precio, sigue a la izquierda).
 *
 * Cuando falta el stop o el objetivo, ese lado queda abierto y toma su tamaño del otro. Cuando
 * faltan los dos no hay nada que marque la escala, así que se usa un margen fijo a cada lado, que
 * se ensancha si el precio se aleja más.
 */

/** Margen a cada lado, en tanto por uno, de una apuesta sin stop ni objetivo */
export const FREE_REACH = 0.05;

/**
 * @param {{ direction: 'LONG'|'SHORT', stop?: number|null, target?: number|null }} bet
 * @param {number} base - precio de referencia: la entrada si ya entró; si no, el último precio
 * @param {number[]} [marks] - otros precios que deben caber en la línea (el actual, la entrada fijada)
 * @returns {{ at: (price: number) => number, hasStop: boolean, hasTarget: boolean, isFree: boolean,
 *   edges: { left: number, right: number } }} `at` da la posición de un precio, de 0 a 100;
 *   `edges`, la variación del precio (en %) que representa cada extremo
 */
export function trackScale(bet, base, marks = []) {
  const sign = bet.direction === 'SHORT' ? -1 : 1;
  const toward = (level) => sign * (level / base - 1); // positivo = a favor de la apuesta
  const stop = bet.stop ? toward(bet.stop) : null;
  const target = bet.target ? toward(bet.target) : null;
  const others = marks.filter((mark) => Number.isFinite(mark) && mark > 0).map(toward);
  const isFree = stop === null && target === null;

  const farthest = Math.max(0, ...others.map(Math.abs));
  const reach = Math.max(Math.abs(stop ?? 0), Math.abs(target ?? 0), farthest * 1.2, isFree ? FREE_REACH : 0);
  // Un lado abierto es algo más corto que el otro, salvo que no haya ninguno de los dos
  const open = isFree ? reach : reach * 0.8;
  const left = stop !== null ? Math.min(stop, 0, ...others) : -Math.max(open, -Math.min(0, ...others) * 1.15);
  const right = target !== null ? Math.max(target, 0, ...others) : Math.max(open, Math.max(0, ...others) * 1.15);

  return {
    at: (price) => Math.max(0, Math.min(100, ((toward(price) - left) / (right - left)) * 100)),
    hasStop: stop !== null,
    hasTarget: target !== null,
    isFree,
    edges: { left: sign * left * 100, right: sign * right * 100 },
  };
}

/** ¿Va a favor de la apuesta pasar de un precio a otro? */
export function isInFavor(bet, from, to) {
  return bet.direction === 'SHORT' ? to <= from : to >= from;
}
