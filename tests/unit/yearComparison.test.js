import { describe, expect, test } from 'bun:test';
import { DAY_MS, buildComparisonRequest } from '@/components/dashboard/progressionRange';
import { periodPerformance } from '@/lib/utils/periodPerformance';
import { buildYearComparison, performanceCurve } from '@/lib/utils/yearComparison';

const at = (y, m, d, h = 0) => new Date(y, m - 1, d, h);
const row = (date, value, invested = 1000, realizedGain = 0) => ({ date: date.toISOString(), value, invested, realizedGain });
const range = { from: at(2027, 1, 1).getTime(), previousFrom: at(2026, 1, 1).getTime() };

describe('performanceCurve', () => {
  test('sale de 0 y acaba en el rendimiento del periodo, sin contar aportaciones', () => {
    const points = [
      { ts: 1, value: 1000, invested: 1000 },
      { ts: 2, value: 1100, invested: 1000 },
      { ts: 3, value: 1650, invested: 1500 },
    ];
    const curve = performanceCurve(points);
    expect(curve.map(({ ts }) => ts)).toEqual([1, 2, 3]);
    expect(curve[0].pct).toBe(0);
    expect(curve[1].pct).toBeCloseTo(10, 9);
    expect(curve[2].pct).toBe(periodPerformance(points).netGainPct);
  });
});

describe('buildYearComparison', () => {
  const current = [row(at(2027, 1, 1), 1000), row(at(2027, 3, 14), 1030)];
  const previous = [row(at(2026, 1, 1, 9), 1000), row(at(2026, 3, 14), 910)];
  const rest = [row(at(2026, 3, 14), 910), row(at(2026, 6, 1), 1200)];

  test('lleva el año anterior a las fechas de este y lo parte en el mismo día', () => {
    const result = buildYearComparison({ current, previous, rest }, range);
    expect(result.currentPct).toBeCloseTo(3, 9);
    expect(result.previousPct).toBeCloseTo(-9, 9);
    expect(result.previous.map(({ ts }) => ts)).toEqual([at(2027, 1, 1, 9).getTime(), at(2027, 3, 14).getTime()]);
    expect(result.rest[0]).toEqual(result.previous[1]);
    expect(result.rest[1].pct).toBeCloseTo(20, 9);
    expect(result.rest).toHaveLength(2);
  });

  test('sin datos desde el principio del periodo no compara', () => {
    const late = [row(at(2026, 1, 10), 1000), row(at(2026, 3, 14), 910)];
    for (const rows of [late, [], [previous[0]]]) {
      const result = buildYearComparison({ current, previous: rows, rest }, range);
      expect(result).toMatchObject({ previous: [], rest: [], previousPct: null });
      expect(result.currentPct).toBeCloseTo(3, 9);
    }
  });
});

describe('buildComparisonRequest', () => {
  const now = new Date(2027, 2, 14, 21, 20);
  const dateOf = (request, name) => new Date(request.params.get(name));

  test('año: desde el 1 de enero, cortado en este momento, y el resto del año pasado', () => {
    const { current, previous, rest, dates } = buildComparisonRequest('ytd', {}, now);
    expect(dateOf(current, 'startDate')).toEqual(at(2027, 1, 1));
    expect(dateOf(previous, 'startDate')).toEqual(at(2026, 1, 1));
    expect(dateOf(previous, 'endDate')).toEqual(at(2026, 3, 14, 22));
    expect(dateOf(rest, 'startDate')).toEqual(at(2026, 3, 14, 22));
    expect(dateOf(rest, 'endDate').getFullYear()).toBe(2026);
    expect(dates.year).toBe(2027);
    expect(new Date(dates.to).getMonth()).toBe(11);
  });

  test('30 días: las mismas fechas de hace un año, sin resto', () => {
    const { current, previous, rest, dates } = buildComparisonRequest('30d', {}, now);
    expect(dateOf(current, 'startDate')).toEqual(at(2027, 2, 12));
    expect(dateOf(previous, 'startDate')).toEqual(at(2026, 2, 12));
    expect(rest).toBeNull();
    expect(dates.to).toBe(now.getTime());
  });

  test('fechas: un periodo ya pasado se compara entero', () => {
    const { previous, dates } = buildComparisonRequest('custom', { from: '2026-05-01', to: '2026-05-31' }, now);
    expect(dateOf(previous, 'startDate')).toEqual(at(2025, 5, 1));
    expect(dateOf(previous, 'endDate')).toEqual(at(2025, 6, 1));
    expect(dates.year).toBe(2026);
    expect(dates.to - dates.from).toBeGreaterThan(30 * DAY_MS);
  });

  test('sin fechas, al revés o en el futuro no hay petición', () => {
    expect(buildComparisonRequest('custom', { from: '', to: '' }, now)).toBeNull();
    expect(buildComparisonRequest('custom', { from: '2026-06-01', to: '2026-05-01' }, now)).toBeNull();
    expect(buildComparisonRequest('custom', { from: '2028-06-01', to: '2028-07-01' }, now)).toBeNull();
  });

  test('el 31 de diciembre ya no queda resto', () => {
    expect(buildComparisonRequest('ytd', {}, new Date(2027, 11, 31, 20)).rest).toBeNull();
  });
});
