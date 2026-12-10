import { describe, expect, test } from 'bun:test';
import { DEMO_OPERATIONS, DEMO_OPERATION_IDS, computeDemo, toggleDemoOperation } from '@/lib/utils/demoLedger';

describe('toggleDemoOperation', () => {
  test('marca y desmarca conservando el orden del cuaderno', () => {
    expect(toggleDemoOperation([], 'stake')).toEqual(['stake']);
    expect(toggleDemoOperation(['stake'], 'fx')).toEqual(['fx', 'stake']);
    expect(toggleDemoOperation(['fx', 'stake'], 'fx')).toEqual(['stake']);
  });

  test('marcar la venta marca también su compra', () => {
    expect(toggleDemoOperation([], 'sell-aapl')).toEqual(['buy-aapl', 'sell-aapl']);
  });

  test('quitar la compra quita la venta que dependía de ella', () => {
    expect(toggleDemoOperation(['buy-aapl', 'buy-btc', 'sell-aapl'], 'buy-aapl')).toEqual(['buy-btc']);
  });

  test('cada dependencia apunta a una operación existente', () => {
    for (const operation of DEMO_OPERATIONS) {
      if (operation.requires) expect(DEMO_OPERATION_IDS).toContain(operation.requires);
    }
  });
});

describe('computeDemo', () => {
  test('sin operaciones no devuelve nada', () => {
    expect(computeDemo([])).toEqual({ portfolio: null, analysis: null, fx: null, staking: null, leverage: null });
    expect(computeDemo()).toEqual(computeDemo([]));
  });

  test('las compras forman la cartera, valorada a precio actual', () => {
    const { portfolio, analysis } = computeDemo(['buy-aapl', 'buy-btc']);

    // 10 AAPL a 210 $ y 0,02 BTC a 68.000 $
    expect(portfolio.value).toBeCloseTo(3460, 6);
    // Coste con comisiones: 1.801 $ + 1.202 $
    expect(portfolio.invested).toBeCloseTo(3003, 6);
    expect(portfolio.roi).toBeCloseTo((457 / 3003) * 100, 6);
    expect(portfolio.holdings.map((holding) => holding.ticker)).toEqual(['AAPL', 'BTC']);
    expect(portfolio.holdings[0].percentage + portfolio.holdings[1].percentage).toBeCloseTo(100, 6);
    // Sin ventas no hay nada que analizar
    expect(analysis).toBeNull();
  });

  test('la venta realiza ganancia y reduce la posición', () => {
    const { portfolio, analysis } = computeDemo(['buy-aapl', 'sell-aapl']);

    // Ingresos 4 × 205 − 1; coste 4 × 180 + la parte de la comisión de compra (0,40)
    expect(analysis.realized).toBeCloseTo(819 - 720.4, 6);
    expect(analysis).toMatchObject({ winRate: 100, trades: 1 });
    expect(portfolio.holdings).toHaveLength(1);
    expect(portfolio.holdings[0]).toMatchObject({ ticker: 'AAPL', quantity: 6 });
    expect(portfolio.value).toBeCloseTo(1260, 6);
    expect(portfolio.invested).toBeCloseTo(1080.6, 6);
  });

  test('una venta sin su compra se ignora', () => {
    expect(computeDemo(['sell-aapl'])).toEqual(computeDemo([]));
    expect(computeDemo(['buy-btc', 'sell-aapl']).analysis).toBeNull();
  });

  test('el cambio de divisa se compara con el tipo de hoy', () => {
    const { fx } = computeDemo(['fx']);

    expect(fx.usd).toBeCloseTo(3240, 6);
    // 3.240 $ valen hoy 3.085,71 €: 85,71 € más que los 3.000 € cambiados
    expect(fx.difference).toBeCloseTo(3240 / 1.05 - 3000, 6);
    expect(fx.percentage).toBeCloseTo(((3240 / 1.05 - 3000) / 3000) * 100, 6);
  });

  test('el staking proyecta la recompensa anual', () => {
    const { staking } = computeDemo(['stake']);

    expect(staking.ticker).toBe('ETH');
    expect(staking.annualCoin).toBeCloseTo(0.06, 10);
    expect(staking.annualUsd).toBeCloseTo(204, 6);
  });

  test('la posición apalancada da exposición, P&L sobre la garantía y precio de liquidación', () => {
    const { leverage } = computeDemo(['cfd']);

    expect(leverage.exposure).toBe(2000);
    // 2.000 $ a 110 $ son 18,18 unidades; a 125 $ ganan 15 $ cada una
    expect(leverage.netPnl).toBeCloseTo((2000 / 110) * 15, 6);
    expect(leverage.roi).toBeCloseTo(((2000 / 110) * 15 * 100) / 400, 6);
    // Pierde la mitad de la garantía (200 $) si cae 11 $
    expect(leverage.liquidationPrice).toBeCloseTo(99, 6);
    expect(leverage).toMatchObject({ entryPrice: 110, currentPrice: 125, margin: 400 });
  });

  test('con todo marcado están los cinco bloques', () => {
    const demo = computeDemo(DEMO_OPERATION_IDS);

    for (const block of Object.values(demo)) expect(block).not.toBeNull();
    // 6 AAPL + 0,02 BTC
    expect(demo.portfolio.value).toBeCloseTo(2620, 6);
  });
});
