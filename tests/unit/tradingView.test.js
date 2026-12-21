import { describe, expect, test } from 'bun:test';
import { tradingViewUrl } from '@/lib/utils/tradingView';

describe('tradingViewUrl', () => {
  test('acciones: el ticker tal cual, sin bolsa', () => {
    expect(tradingViewUrl('NVDA', 'STOCK')).toBe('https://www.tradingview.com/symbols/NVDA/');
    expect(tradingViewUrl('ttwo', 'STOCK')).toBe('https://www.tradingview.com/symbols/TTWO/');
  });

  test('cripto: el par contra el dólar', () => {
    expect(tradingViewUrl('SOL', 'CRYPTO')).toBe('https://www.tradingview.com/symbols/SOLUSD/');
    expect(tradingViewUrl('BTC', 'CRYPTO')).toBe('https://www.tradingview.com/symbols/BTCUSD/');
  });

  test('sin tipo se trata como acción', () => {
    expect(tradingViewUrl('AAPL')).toBe('https://www.tradingview.com/symbols/AAPL/');
  });

  test('sin ticker no hay enlace', () => {
    expect(tradingViewUrl('', 'STOCK')).toBeNull();
    expect(tradingViewUrl(null)).toBeNull();
  });

  test('el ticker no puede salirse de la ruta de la ficha', () => {
    expect(tradingViewUrl('BRK.B', 'STOCK')).toBe('https://www.tradingview.com/symbols/BRK.B/');
    expect(tradingViewUrl('../X', 'STOCK')).toBe('https://www.tradingview.com/symbols/..%2FX/');
  });
});
