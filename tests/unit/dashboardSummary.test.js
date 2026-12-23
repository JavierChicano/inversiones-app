/** Cálculos de la tarjeta de resumen: barras de resultado por posición y porciones del reparto */
import { describe, expect, test } from 'bun:test';
import { layoutPositionBars } from '@/components/dashboard/positionLayout';
import { buildSlices } from '@/components/dashboard/allocationSlices';

const position = (ticker, gainLoss) => ({ ticker, gainLoss });

describe('layoutPositionBars', () => {
  test('ordena de la que más gana a la que más pierde, con la misma escala a los dos lados', () => {
    const { zero, bars } = layoutPositionBars([position('A', -300), position('B', 100), position('C', -200)], 60);
    expect(bars.map((bar) => bar.position.ticker)).toEqual(['B', 'C', 'A']);
    expect(zero).toBe(15);
    expect(bars.map((bar) => bar.height)).toEqual([15, 30, 45]);
    expect(bars.map((bar) => bar.top)).toEqual([0, 15, 15]);
  });

  test('solo ganancias o solo pérdidas: el cero va al borde y la mayor ocupa todo el alto', () => {
    expect(layoutPositionBars([position('A', 50), position('B', 10)], 60)).toMatchObject({ zero: 60, bars: [{ top: 0, height: 60 }, {}] });
    expect(layoutPositionBars([position('A', -50)], 60)).toMatchObject({ zero: 0, bars: [{ top: 0, height: 60 }] });
  });

  test('una posición minúscula junto a otra enorme se ve y ninguna barra se sale', () => {
    const { bars } = layoutPositionBars([position('A', 0.01), position('B', -50_000), position('C', -1)], 60);
    for (const bar of bars) {
      expect(bar.height).toBeGreaterThanOrEqual(3);
      expect(bar.top).toBeGreaterThanOrEqual(0);
      expect(bar.top + bar.height).toBeLessThanOrEqual(60);
    }
  });

  test('sin posiciones o sin resultado no hay divisiones entre cero', () => {
    expect(layoutPositionBars([], 60).bars).toEqual([]);
    expect(layoutPositionBars([position('A', 0)], 60).bars[0]).toMatchObject({ top: 30, height: 0 });
    expect(layoutPositionBars([position('A', 0), position('B', 5)], 60).bars[1].height).toBe(0);
  });
});

describe('buildSlices', () => {
  test('con 13 posiciones nombra las 10 mayores y junta el resto en "Otros" sin perder valor', () => {
    const positions = Array.from({ length: 13 }, (_, i) => ({ ticker: `T${String(i).padStart(2, '0')}`, currentValue: 100 - i }));
    const slices = buildSlices(positions);
    expect(slices).toHaveLength(11);
    expect(slices.at(-1)).toMatchObject({ name: 'Otros', isOthers: true, value: 90 + 89 + 88 });
    expect(new Set(slices.map((slice) => slice.color)).size).toBe(11);
    expect(slices.reduce((sum, slice) => sum + slice.value, 0)).toBe(positions.reduce((sum, item) => sum + item.currentValue, 0));
  });

  test('el color sigue al activo aunque cambien los precios', () => {
    const colors = (list) => Object.fromEntries(buildSlices(list).map((slice) => [slice.name, slice.color]));
    expect(colors([{ ticker: 'A', currentValue: 1 }, { ticker: 'B', currentValue: 9 }])).toEqual(
      colors([{ ticker: 'A', currentValue: 9 }, { ticker: 'B', currentValue: 1 }])
    );
  });
});
