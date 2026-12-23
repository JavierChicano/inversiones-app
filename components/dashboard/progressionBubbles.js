/**
 * Geometría del gráfico de progresión (sin ECharts, para poder probarla): dónde va cada burbuja de
 * operaciones y qué fechas se rotulan en el eje.
 */
import { DAY_MS } from './progressionRange';

export const BUBBLE_HEIGHT = 24;
/** Separación entre la burbuja y lo más alto de las líneas que tiene debajo */
const LINE_GAP = 14;
/** Separación mínima entre dos burbujas vecinas; con menos, se juntan en una */
const BUBBLE_GAP = 6;

const BADGE_SIZE = 16;
const EDGE_PADDING = 4;
const TEXT_GAP = 5;
const END_PADDING = 6;
const PART_GAP = 4;

/** "NVDA SOL", o "NVDA ×2" si el mismo activo se repite */
function tickerNames(operations) {
  const counts = new Map();
  for (const { ticker } of operations) counts.set(ticker, (counts.get(ticker) ?? 0) + 1);
  return [...counts].map(([ticker, count]) => (count > 1 ? `${ticker} ×${count}` : ticker));
}

/**
 * Contenido de una burbuja: una insignia por sentido (compras y ventas) y su texto. Con un solo
 * activo o pocas operaciones se nombran; con más, solo se cuenta cuántas hay de cada sentido.
 */
function bubbleContent(operations, maxNames, measure) {
  const sides = ['BUY', 'SELL']
    .map((type) => ({ type, operations: operations.filter((operation) => operation.type === type) }))
    .filter((side) => side.operations.length > 0)
    .map((side) => ({ ...side, names: tickerNames(side.operations) }));
  const named = operations.length <= maxNames || sides.reduce((sum, side) => sum + side.names.length, 0) === 1;

  let offset = EDGE_PADDING;
  const parts = sides.map((side, index) => {
    if (index > 0) offset += PART_GAP;
    const text = named ? side.names.join(' ') : String(side.operations.length);
    const part = { type: side.type, text, badgeX: offset + BADGE_SIZE / 2, textX: offset + BADGE_SIZE + TEXT_GAP };
    offset = part.textX + measure(text) + END_PADDING;
    return part;
  });

  return { parts, width: Math.ceil(offset) };
}

/**
 * Coloca las burbujas de operaciones encima de las líneas. Las que se pisarían se juntan en una
 * sola, así que nunca se solapan, y cada una queda por encima de todo lo que tiene debajo.
 *
 * @param {Array<{ index: number, x: number, y: number, operations: Array<{ type: string, ticker: string }> }>} marks
 *   puntos con operaciones, en orden cronológico y en píxeles
 * @param {{ left: number, right: number, maxNames: number, measure: (text: string) => number,
 *   topBetween: (from: number, to: number) => number }} options `topBetween` da la `y` más alta de
 *   las líneas entre dos `x`
 * @returns {Array<{ marks: Array, anchor: object, x: number, y: number, width: number, parts: Array }>}
 */
export function layoutBubbles(marks, { left, right, maxNames, measure, topBetween }) {
  const build = (members) => {
    const { parts, width } = bubbleContent(members.flatMap((mark) => mark.operations), maxNames, measure);
    const center = (members[0].x + members[members.length - 1].x) / 2;
    const x = Math.max(left, Math.min(right - width, center - width / 2));
    return { marks: members, parts, width, x };
  };

  // Se juntan primero las dos que más cerca están: si se fueran juntando de izquierda a derecha,
  // con operaciones muy seguidas la primera burbuja acabaría tragándose a todas las demás
  const placed = marks.map((mark) => build([mark]));
  for (;;) {
    let closest = -1;
    let closestDistance = Infinity;
    for (let i = 1; i < placed.length; i++) {
      const [previous, current] = [placed[i - 1], placed[i]];
      if (previous.x + previous.width + BUBBLE_GAP <= current.x) continue;
      const distance = Math.abs(current.x + current.width / 2 - (previous.x + previous.width / 2));
      if (distance < closestDistance) [closest, closestDistance] = [i, distance];
    }
    if (closest === -1) break;
    placed.splice(closest - 1, 2, build([...placed[closest - 1].marks, ...placed[closest].marks]));
  }

  return placed.map((bubble) => {
    const middle = bubble.x + bubble.width / 2;
    const anchor = bubble.marks.reduce((best, mark) => (Math.abs(mark.x - middle) < Math.abs(best.x - middle) ? mark : best));
    const top = Math.min(topBetween(bubble.x, bubble.x + bubble.width), ...bubble.marks.map((mark) => mark.y));
    return { ...bubble, anchor, y: Math.max(1, top - LINE_GAP - BUBBLE_HEIGHT) };
  });
}

const DAY_STEPS = [1, 2, 5, 10, 15];
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60];

/**
 * Fechas que se rotulan en el eje, a intervalos regulares (cada 1, 2, 5, 10 o 15 días, o cada
 * varios meses) según el sitio que hay. Son medianoches locales.
 * @param {number} from - primer instante de la serie (ms)
 * @param {number} to - último instante de la serie (ms)
 * @param {number} width - ancho del eje en píxeles
 * @param {number} minSpacing - píxeles mínimos entre dos fechas
 * @returns {number[]}
 */
export function axisDates(from, to, width, minSpacing) {
  if (!(to > from)) return [from];

  const pixelsPerDay = width / ((to - from) / DAY_MS);
  const dates = [];
  const dayStep = DAY_STEPS.find((step) => step * pixelsPerDay >= minSpacing);

  if (dayStep) {
    const day = new Date(from);
    day.setHours(0, 0, 0, 0);
    if (day.getTime() < from) day.setDate(day.getDate() + 1);
    for (; day.getTime() <= to; day.setDate(day.getDate() + dayStep)) dates.push(day.getTime());
  } else {
    const step = MONTH_STEPS.find((months) => months * 30 * pixelsPerDay >= minSpacing) ?? MONTH_STEPS[MONTH_STEPS.length - 1];
    const start = new Date(from);
    const month = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    for (; month.getTime() <= to; month.setMonth(month.getMonth() + step)) dates.push(month.getTime());
  }

  // Con menos de un día de historia no hay ninguna medianoche dentro
  return dates.length > 0 ? dates : [from];
}
