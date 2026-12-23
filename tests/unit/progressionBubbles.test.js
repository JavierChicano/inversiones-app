import { describe, expect, test } from 'bun:test';
import { BUBBLE_HEIGHT, axisDates, layoutBubbles } from '@/components/dashboard/progressionBubbles';
import { DAY_MS } from '@/components/dashboard/progressionRange';

const buy = (ticker) => ({ type: 'BUY', ticker });
const sell = (ticker) => ({ type: 'SELL', ticker });
const options = { left: 0, right: 600, maxNames: 3, measure: (text) => text.length * 7, topBetween: () => 100 };
const mark = (x, ...operations) => ({ index: x, x, y: 100, operations });

describe('layoutBubbles', () => {
  test('una operación suelta se nombra y queda centrada encima de la línea', () => {
    const [bubble] = layoutBubbles([mark(300, buy('NVDA'))], options);
    expect(bubble.parts).toHaveLength(1);
    expect(bubble.parts[0]).toMatchObject({ type: 'BUY', text: 'NVDA' });
    expect(bubble.x + bubble.width / 2).toBeCloseTo(300, 0);
    expect(bubble.y + BUBBLE_HEIGHT).toBeLessThan(100);
  });

  test('separa compras y ventas y agrupa las repetidas del mismo activo', () => {
    const [bubble] = layoutBubbles([mark(300, sell('SOL'), buy('NVDA'), buy('NVDA'))], options);
    expect(bubble.parts.map((part) => [part.type, part.text])).toEqual([['BUY', 'NVDA ×2'], ['SELL', 'SOL']]);
  });

  test('con demasiados activos cuenta las operaciones en vez de nombrarlas', () => {
    const [bubble] = layoutBubbles([mark(300, buy('A'), buy('B'), buy('C'), sell('D'))], options);
    expect(bubble.parts.map((part) => part.text)).toEqual(['3', '1']);
  });

  test('las que se pisarían se juntan; las demás nunca se solapan ni pierden operaciones', () => {
    const marks = Array.from({ length: 60 }, (_, i) => mark(i * 10, i % 3 ? buy('NVDA') : sell('SOL')));
    const bubbles = layoutBubbles(marks, options);
    expect(bubbles.length).toBeGreaterThan(2);
    bubbles.forEach((bubble, i) => {
      expect(bubble.x).toBeGreaterThanOrEqual(options.left);
      expect(bubble.x + bubble.width).toBeLessThanOrEqual(options.right);
      if (i > 0) expect(bubble.x).toBeGreaterThan(bubbles[i - 1].x + bubbles[i - 1].width);
    });
    expect(bubbles.flatMap((bubble) => bubble.marks)).toEqual(marks);
  });

  test('no se sale por los bordes', () => {
    const [first, last] = layoutBubbles([mark(0, buy('NVDA')), mark(600, buy('NVDA'))], options);
    expect(first.x).toBe(0);
    expect(last.x + last.width).toBe(600);
  });
});

describe('axisDates', () => {
  const from = new Date(2026, 10, 14, 15).getTime();
  const daysOf = (dates) => dates.slice(1).map((date, i) => Math.round((date - dates[i]) / DAY_MS));

  test('30 días a todo el ancho: una fecha cada cinco días', () => {
    const dates = axisDates(from, from + 30 * DAY_MS, 1200, 90);
    expect(dates).toHaveLength(6);
    expect(daysOf(dates).every((days) => days === 5)).toBe(true);
  });

  test('en menos ancho separa más las fechas, también a intervalos regulares', () => {
    expect(new Set(daysOf(axisDates(from, from + 30 * DAY_MS, 270, 52)))).toEqual(new Set([10]));
  });

  test('un año: primeros de mes', () => {
    const dates = axisDates(from, from + 365 * DAY_MS, 1200, 90);
    expect(dates).toHaveLength(12);
    expect(dates.every((date) => new Date(date).getDate() === 1)).toBe(true);
  });

  test('con menos de un día de historia, o un solo punto, rotula el principio', () => {
    expect(axisDates(from, from + 3_600_000, 1200, 90)).toEqual([from]);
    expect(axisDates(from, from, 1200, 90)).toEqual([from]);
  });
});
