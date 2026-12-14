import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  describeAlpacaError,
  fetchAlpacaCryptoPrices,
  fetchAlpacaStockPrices,
  isAlpacaConfigured,
  pickCryptoPrice,
  pickStockPrice,
} from '@/lib/services/alpaca.service';
import { installFetchMock } from '../helpers/fetchMock.js';

const NOW = Date.parse('2026-12-14T17:45:00Z'); // lunes, 12:45 en Nueva York
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
const trade = (price, minutesAgo, conditions = ['@']) => ({ p: price, t: ago(minutesAgo), c: conditions });

let fetchMock;

beforeEach(() => {
  process.env.ALPACA_API_KEY = 'test-alpaca-key';
  process.env.ALPACA_API_SECRET = 'test-alpaca-secret';
});
afterEach(() => {
  fetchMock?.restore();
  process.env.ALPACA_API_KEY = '';
  process.env.ALPACA_API_SECRET = '';
});

describe('pickStockPrice', () => {
  const consolidated = { latestTrade: trade(333.14, 15), dailyBar: { c: 333.22 } };

  test('con una operación reciente en IEX se usa su precio, que va al segundo', () => {
    expect(pickStockPrice({ latestTrade: trade(333.4, 0) }, consolidated, NOW)).toBe(333.4);
    expect(pickStockPrice({ latestTrade: trade(333.4, 14) }, consolidated, NOW)).toBe(333.4);
  });

  test('si IEX lleva 15 minutos o más sin operar manda el consolidado', () => {
    expect(pickStockPrice({ latestTrade: trade(330, 15) }, consolidated, NOW)).toBe(333.22);
    expect(pickStockPrice({ latestTrade: trade(330, 4000) }, consolidated, NOW)).toBe(333.22);
    expect(pickStockPrice(undefined, consolidated, NOW)).toBe(333.22);
  });

  test('las operaciones de fuera de horario no fijan el precio: queda el cierre oficial', () => {
    const afterHours = { latestTrade: trade(339.27, 2, ['@', 'T']), dailyBar: { c: 338.5 } };
    const official = { latestTrade: trade(339.46, 15, ['@', 'T']), dailyBar: { c: 338.65 } };
    expect(pickStockPrice(afterHours, official, NOW)).toBe(338.65);
    expect(pickStockPrice({ latestTrade: trade(339, 1, ['@', 'U']) }, official, NOW)).toBe(338.65);
  });

  test('sin feed consolidado se queda con lo mejor de IEX', () => {
    expect(pickStockPrice({ latestTrade: trade(330, 60), dailyBar: { c: 331 } }, undefined, NOW)).toBe(331);
    expect(pickStockPrice({ latestTrade: trade(330, 60) }, undefined, NOW)).toBe(330);
    expect(pickStockPrice({ latestTrade: trade(339, 1, ['@', 'T']), dailyBar: { c: 338.5 } }, undefined, NOW)).toBe(338.5);
  });

  test('sin datos válidos no hay precio', () => {
    expect(pickStockPrice(undefined, undefined, NOW)).toBeNull();
    expect(pickStockPrice({ latestTrade: { p: 0, t: ago(0), c: ['@'] } }, { dailyBar: { c: 0 } }, NOW)).toBeNull();
    expect(pickStockPrice({ latestTrade: { p: 10, t: 'no es una fecha', c: ['@'] } }, { dailyBar: { c: 12 } }, NOW)).toBe(12);
  });
});

describe('pickCryptoPrice', () => {
  const quote = (bid, ask, minutesAgo = 0) => ({ bp: bid, ap: ask, t: ago(minutesAgo) });

  test('usa el punto medio de la horquilla, aunque la última operación sea vieja', () => {
    expect(pickCryptoPrice({ latestQuote: quote(56.79, 56.83), latestTrade: trade(56.2, 180) }, NOW)).toBeCloseTo(56.81, 9);
  });

  test('una horquilla vieja, vacía o demasiado ancha no vale', () => {
    const recentTrade = trade(100, 3);
    expect(pickCryptoPrice({ latestQuote: quote(99, 101, 30), latestTrade: recentTrade }, NOW)).toBe(100);
    expect(pickCryptoPrice({ latestQuote: quote(0, 0), latestTrade: recentTrade }, NOW)).toBe(100);
    expect(pickCryptoPrice({ latestQuote: quote(90, 110), latestTrade: recentTrade }, NOW)).toBe(100);
  });

  test('un par que Alpaca ya no negocia (datos de hace años) no da precio', () => {
    expect(pickCryptoPrice({ latestQuote: quote(1, 1, 800_000), latestTrade: trade(1, 800_000) }, NOW)).toBeNull();
    expect(pickCryptoPrice({ latestQuote: quote(0, 0, 1_900_000), latestTrade: trade(0.0669, 1_900_000) }, NOW)).toBeNull();
    expect(pickCryptoPrice(undefined, NOW)).toBeNull();
  });
});

describe('peticiones a Alpaca', () => {
  test('isAlpacaConfigured exige clave y secreto', () => {
    expect(isAlpacaConfigured()).toBe(true);
    process.env.ALPACA_API_SECRET = '';
    expect(isAlpacaConfigured()).toBe(false);
  });

  test('acciones: una petición por feed con todos los símbolos, y las claves solo en cabeceras', async () => {
    fetchMock = installFetchMock([
      { match: /stocks\/snapshots\?.*feed=iex/, response: { AAPL: { latestTrade: trade(333.4, 0) } } },
      { match: /stocks\/snapshots\?.*feed=delayed_sip/, response: { AAPL: { dailyBar: { c: 333.2 } }, TTWO: { dailyBar: { c: 215.6 } } } },
    ]);

    const prices = await fetchAlpacaStockPrices(['AAPL', 'TTWO', 'NOEXISTE'], { now: NOW });

    expect([...prices]).toEqual([['AAPL', 333.4], ['TTWO', 215.6]]);
    expect(fetchMock.calls).toHaveLength(2);
    for (const call of fetchMock.calls) {
      const url = new URL(call.url);
      expect(url.origin + url.pathname).toBe('https://data.alpaca.markets/v2/stocks/snapshots');
      expect(url.searchParams.get('symbols')).toBe('AAPL,TTWO,NOEXISTE');
      expect(call.url).not.toContain('test-alpaca');
      expect(call.init.headers['APCA-API-KEY-ID']).toBe('test-alpaca-key');
      expect(call.init.headers['APCA-API-SECRET-KEY']).toBe('test-alpaca-secret');
    }
  });

  test('acciones: no envía símbolos mal formados, que harían a Alpaca rechazar la petición entera', async () => {
    fetchMock = installFetchMock([{ match: /stocks\/snapshots/, response: {} }]);

    // Alpaca solo admite letras y puntos: con BRK-B, 3M, A1 o EUR/USD devuelve 400 para todos
    await fetchAlpacaStockPrices(['BRK.B', 'EUR/USD', '^GSPC', 'BRK-B', '3M', 'A1', 'A_B', 'AAPL'], { now: NOW });

    expect(new URL(fetchMock.calls[0].url).searchParams.get('symbols')).toBe('BRK.B,AAPL');
  });

  test('cripto: no envía tickers con cifras u otros caracteres, que harían rechazar la petición entera', async () => {
    fetchMock = installFetchMock([
      { match: /crypto\/us\/snapshots/, response: { snapshots: { 'BTC/USD': { latestQuote: { bp: 100, ap: 100.02, t: ago(0) } } } } },
    ]);

    const prices = await fetchAlpacaCryptoPrices(['1INCH', 'BTC', 'USD1', 'FIGR_HELOC'], { now: NOW });

    expect(new URL(fetchMock.calls[0].url).searchParams.get('symbols')).toBe('BTC/USD');
    expect([...prices.keys()]).toEqual(['BTC']);
  });

  test('un rechazo de Alpaca incluye su motivo en el error', async () => {
    fetchMock = installFetchMock([
      { match: /crypto\/us\/snapshots/, status: 400, response: { message: 'invalid symbol: X/USD does not match ^[A-Z]+x?/[A-Z]+$' } },
    ]);

    await expect(fetchAlpacaCryptoPrices(['BTC'], { now: NOW })).rejects.toThrow(
      'HTTP 400 (invalid symbol: X/USD does not match ^[A-Z]+x?/[A-Z]+$)'
    );
  });

  test('acciones: lanza solo si fallan los dos feeds', async () => {
    fetchMock = installFetchMock([
      { match: /feed=iex/, status: 429, response: {} },
      { match: /feed=delayed_sip/, response: { AAPL: { dailyBar: { c: 333.2 } } } },
    ]);
    expect((await fetchAlpacaStockPrices(['AAPL'], { now: NOW })).get('AAPL')).toBe(333.2);
    fetchMock.restore();

    fetchMock = installFetchMock([{ match: /stocks\/snapshots/, status: 403, response: { message: 'forbidden' } }]);
    await expect(fetchAlpacaStockPrices(['AAPL'], { now: NOW })).rejects.toThrow('HTTP 403');
  });

  test('sin símbolos no hace ninguna petición', async () => {
    fetchMock = installFetchMock([]);
    expect((await fetchAlpacaStockPrices([], { now: NOW })).size).toBe(0);
    expect((await fetchAlpacaCryptoPrices([], { now: NOW })).size).toBe(0);
    expect(fetchMock.calls).toHaveLength(0);
  });

  test('cripto: pide los pares contra USD en una sola petición', async () => {
    fetchMock = installFetchMock([
      {
        match: /v1beta3\/crypto\/us\/snapshots/,
        response: { snapshots: { 'BTC/USD': { latestQuote: { bp: 46633.7, ap: 46644.7, t: ago(0) } } } },
      },
    ]);

    const prices = await fetchAlpacaCryptoPrices(['BTC', 'BNB'], { now: NOW });

    expect(prices.get('BTC')).toBeCloseTo(46639.2, 6);
    expect(prices.has('BNB')).toBe(false);
    expect(new URL(fetchMock.calls[0].url).searchParams.get('symbols')).toBe('BTC/USD,BNB/USD');
  });

  test('describeAlpacaError resume el motivo sin datos sensibles', () => {
    expect(describeAlpacaError(new Error('HTTP 503'))).toBe('HTTP 503');
    expect(describeAlpacaError(Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' }))).toBe('sin respuesta en 10 s');
    expect(describeAlpacaError(undefined)).toBe('error desconocido');
  });
});
