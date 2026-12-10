/**
 * Geometría y color del reloj de mercados (components/home/MarketDial.js).
 *
 * El dial es una esfera de 24 horas: mediodía arriba, medianoche abajo, sentido horario.
 * Los ángulos van en grados, en sentido horario y con 0 arriba.
 */

export const SIZE = 680;
export const CENTER = SIZE / 2;

/** Dos decimales: mismo texto en el HTML del servidor y en el navegador */
const round = (value) => Math.round(value * 100) / 100;

/** Punto [x, y] del dial a `radius` del centro y en el ángulo dado */
export function polar(radius, degrees) {
  const radians = (degrees * Math.PI) / 180;
  return [round(CENTER + radius * Math.sin(radians)), round(CENTER - radius * Math.cos(radians))];
}

/** Ángulo de una hora del día (0-24, con decimales) */
export function hourToAngle(hour) {
  return (hour - 12) * 15;
}

/** Hora local del navegador (0-24, con decimales) de un instante */
export function localHour(instant) {
  const date = new Date(instant);
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

/** Arco de circunferencia desde `start`, recorriendo `sweep` grados en sentido horario */
export function arcPath(radius, start, sweep) {
  const [x0, y0] = polar(radius, start);

  if (sweep >= 359.9) {
    const [x1, y1] = polar(radius, start + 180);
    return `M${x0} ${y0}A${radius} ${radius} 0 1 1 ${x1} ${y1}A${radius} ${radius} 0 1 1 ${x0} ${y0}Z`;
  }

  const [x1, y1] = polar(radius, start + sweep);
  return `M${x0} ${y0}A${radius} ${radius} 0 ${sweep > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

/**
 * Color del cielo a lo largo del día: añil de noche, cian a mediodía y dos destellos cálidos
 * al amanecer y al atardecer. Es el acento de la página (`--sky`): la marca, los botones y el
 * titular toman el de la hora que marca la aguja. Los mercados tienen cada uno su propio color
 * (MARKET_COLORS, en components/markets/marketText.js).
 */
const SKY_STOPS = [
  [0, '#818cf8'],
  [5, '#a78bfa'],
  [7, '#fda4af'],
  [9, '#a5f3fc'],
  [12, '#67e8f9'],
  [16, '#38bdf8'],
  [18.5, '#fcd34d'],
  [20, '#fb7185'],
  [22, '#a78bfa'],
  [24, '#818cf8'],
].map(([hour, hex]) => [hour, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))]);

/** Color del mediodía: el que se usa mientras no se conoce la hora (servidor e hidratación) */
export const DEFAULT_SKY = '#67e8f9';

/**
 * @param {number} hour - hora del día; se normaliza a 0-24
 * @returns {string} color hexadecimal
 */
export function skyColor(hour) {
  const h = ((hour % 24) + 24) % 24;
  let index = 1;
  while (index < SKY_STOPS.length - 1 && SKY_STOPS[index][0] < h) index += 1;

  const [fromHour, from] = SKY_STOPS[index - 1];
  const [toHour, to] = SKY_STOPS[index];
  const t = (h - fromHour) / (toHour - fromHour);

  const channels = from.map((channel, i) => Math.round(channel + (to[i] - channel) * t));
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
