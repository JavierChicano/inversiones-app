import { describe, expect, test } from 'bun:test';
import { evaluateWatchlistItem, sortWatchlist } from '@/lib/utils/watchlist';

const at = (currentPrice, buyPrice = null, sellPrice = null) => evaluateWatchlistItem({ currentPrice, buyPrice, sellPrice });

describe('evaluateWatchlistItem', () => {
  test('por debajo del precio de venta no está alcanzado y dice cuánto falta', () => {
    const status = at(200, null, 250);
    expect(status).toMatchObject({ signal: null, buy: null });
    expect(status.sell.reached).toBe(false);
    expect(status.sell.gap).toBeCloseTo(25, 9);
    expect(status.distance).toBeCloseTo(25, 9);
  });

  test('llega a la compra al bajar y a la venta al subir, también justo en el precio', () => {
    expect(at(80, 80, 120).signal).toBe('BUY');
    expect(at(70, 80).signal).toBe('BUY');
    expect(at(120, 80, 120).signal).toBe('SELL');
    expect(at(130, null, 120).signal).toBe('SELL');
    expect(at(100, 80, 120).signal).toBeNull();
  });

  test('sin precio de mercado no da nada por alcanzado', () => {
    expect(at(0, 80, 120)).toMatchObject({ price: null, signal: null, distance: null, dot: null });
    expect(at(undefined, 80).buy).toMatchObject({ reached: false, gap: null });
  });

  test('sin precios de compra ni venta', () => {
    expect(at(100)).toEqual({ price: 100, buy: null, sell: null, signal: null, distance: null, dot: null, purchases: null });
  });

  test('las compras van en la misma escala que el precio actual', () => {
    const purchases = [{ price: 90, quantity: 3, date: '2026-01-01' }, { price: 110, quantity: 1, date: '2026-02-01' }];
    const both = evaluateWatchlistItem({ currentPrice: 90, buyPrice: 80, sellPrice: 120, purchases });
    expect(both.purchases.average).toBe(95);
    expect(both.purchases.groups[0].mark).toBe(both.dot);
    expect(both.purchases.groups[1].mark).toBeGreaterThan(both.dot);
    // Sin precios con los que medir, alrededor del precio actual
    const none = evaluateWatchlistItem({ currentPrice: 100, purchases });
    expect(none.dot).toBe(50);
    expect(none.purchases.groups.map((group) => group.mark)).toEqual([45, 55]);
    expect(evaluateWatchlistItem({ currentPrice: 0, purchases })).toMatchObject({ dot: null, purchases: { count: 2, groups: [] } });
  });

  test('las compras que se pisarían van juntas en un punto', () => {
    const purchases = [239.53, 234.72, 228.97, 220.41, 214.22, 213.61, 209.61].map((price) => ({ price, quantity: 1, date: '2026-01-01' }));
    const { groups, count } = evaluateWatchlistItem({ currentPrice: 215, sellPrice: 250, purchases }).purchases;
    expect(count).toBe(7);
    expect(groups.reduce((sum, group) => sum + group.items.length, 0)).toBe(7);
    expect(groups.length).toBeGreaterThan(1);
    for (let i = 1; i < groups.length; i += 1) expect(groups[i].mark - groups[i - 1].mark).toBeGreaterThanOrEqual(6);
  });

  test('el punto queda a cada lado de las marcas según el precio y nunca se sale de la barra', () => {
    const between = at(100, 80, 120);
    expect(between.dot).toBeCloseTo(50, 9);
    expect(at(70, 80, 120).dot).toBeLessThan(between.buy.mark);
    expect(at(125, 80, 120).dot).toBeGreaterThan(between.sell.mark);
    // Con un solo precio, cuanto más falta, más lejos de la marca
    expect(at(210, null, 250).dot).toBeGreaterThan(at(130, null, 250).dot);
    expect(at(160, 140).dot).toBeLessThan(at(300, 140).dot);
    for (const status of [at(1, 80, 81), at(9999, 80, 81), at(9999, null, 5), at(0.01, 5)]) {
      expect(status.dot).toBeGreaterThanOrEqual(3);
      expect(status.dot).toBeLessThanOrEqual(97);
    }
  });
});

test('sortWatchlist: primero los alcanzados, luego por cercanía y al final los que no tienen precios', () => {
  const items = [
    { id: 'sin', currentPrice: 10 },
    { id: 'lejos', currentPrice: 100, sellPrice: 180 },
    { id: 'cerca', currentPrice: 100, buyPrice: 95, sellPrice: 300 },
    { id: 'llegó', currentPrice: 100, sellPrice: 90 },
    { id: 'sin2', currentPrice: 20 },
  ];
  expect(sortWatchlist(items).map(({ item }) => item.id)).toEqual(['llegó', 'cerca', 'lejos', 'sin', 'sin2']);
});
