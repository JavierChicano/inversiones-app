import { describe, expect, test } from 'bun:test';
import { periodPerformance } from '@/lib/utils/periodPerformance';

describe('periodPerformance', () => {
  test('sin dos puntos con datos no hay rendimiento', () => {
    expect(periodPerformance([])).toBeNull();
    expect(periodPerformance([{ value: 100, invested: 90 }])).toBeNull();
    expect(periodPerformance([{ value: 100, invested: 90 }, { value: null, invested: 90 }])).toBeNull();
  });

  test('una aportación no cuenta como ganancia', () => {
    const result = periodPerformance([
      { value: 1000, invested: 1000 },
      { value: 1500, invested: 1500 },
    ]);
    expect(result).toEqual({ netGain: 0, netGainPct: 0, capitalChange: 500 });
  });

  test('vender con ganancias no hunde el rendimiento del periodo', () => {
    // Vale 1.200 con coste 1.000; se vende la mitad por 600 (coste 500, 100 realizados)
    const result = periodPerformance([
      { value: 1200, invested: 1000, realized: 0 },
      { value: 600, invested: 500, realized: 100 },
    ]);
    expect(result).toEqual({ netGain: 0, netGainPct: 0, capitalChange: -600 });
  });

  test('el porcentaje va sobre el valor inicial más lo aportado', () => {
    const result = periodPerformance([
      { value: 1000, invested: 1000 },
      { value: 1650, invested: 1500 },
    ]);
    expect(result.netGain).toBe(150);
    expect(result.netGainPct).toBeCloseTo(10, 9);
  });
});
