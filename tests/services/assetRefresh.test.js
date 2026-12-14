import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { db } from '@/lib/db/index';
import { transactions, watchlist } from '@/lib/db/schema';
import { refreshAssetsForUsers } from '@/lib/services/assetRefresh.service';
import { getPriceFeedStatus } from '@/lib/services/priceFeedStatus.service';
import { createTestUser, query, resetDatabase, seedAssets } from '../helpers/db.js';
import { installFetchMock } from '../helpers/fetchMock.js';

const MARKET_OPEN = new Date('2026-11-10T15:00:00Z'); // martes 10:00 ET
const MARKET_CLOSED = new Date('2026-11-15T15:00:00Z'); // domingo

let fetchMock;

async function priceOf(ticker) {
  const rows = await query('SELECT current_price AS price, last_updated AS updated FROM assets WHERE ticker = ?', [ticker]);
  return { price: Number(rows[0].price), updated: rows[0].updated };
}

beforeEach(async () => {
  await resetDatabase();
  await seedAssets([
    { ticker: 'AAPL', type: 'STOCK', currentPrice: 100 },
    { ticker: 'MSFT', type: 'STOCK', currentPrice: 200 },
    { ticker: 'OLD', type: 'STOCK', currentPrice: 5, isActive: false },
    { ticker: 'BTC', type: 'CRYPTO', currentPrice: 60000 },
    { ticker: 'ETH', type: 'CRYPTO', currentPrice: 3000 },
    { ticker: 'EURUSD', type: 'FIAT', currentPrice: 1.05 },
  ]);
});

afterEach(() => fetchMock?.restore());

async function seedUserWithTickers(tickers) {
  const { user } = await createTestUser();
  await db.insert(transactions).values(
    tickers.map((ticker) => ({
      userId: user.id,
      assetTicker: ticker,
      type: 'BUY',
      quantity: 1,
      pricePerUnit: 1,
      fees: 0,
      date: new Date('2026-01-01'),
      createdAt: new Date(),
    }))
  );
  return user;
}

// Sin claves de Alpaca (lo normal en los tests) todos los precios salen del sistema de respaldo
describe('refreshAssetsForUsers con el respaldo (Twelve Data y CoinGecko)', () => {
  test('actualiza acciones en batch, criptos en una llamada y el forex', async () => {
    const user = await seedUserWithTickers(['AAPL', 'MSFT', 'BTC', 'ETH']);
    fetchMock = installFetchMock([
      { match: /twelvedata.com\/price\?symbol=AAPL%2CMSFT/, response: { AAPL: { price: '110' }, MSFT: { price: '210' } } },
      { match: /simple\/price\?ids=bitcoin,ethereum/, response: { bitcoin: { usd: 65000 }, ethereum: { usd: 3100 } } },
      { match: /quote\?symbol=EUR%2FUSD/, response: { close: '1.0900' } },
    ]);

    const result = await refreshAssetsForUsers({ userIds: [user.id], now: MARKET_OPEN });

    expect(result.success).toBe(true);
    expect(result.total).toBe(5);
    expect(result.updated).toBe(5);
    expect(result.failed).toBe(0);
    expect(fetchMock.calls).toHaveLength(3);

    expect((await priceOf('AAPL')).price).toBe(110);
    expect((await priceOf('MSFT')).price).toBe(210);
    expect((await priceOf('BTC')).price).toBe(65000);
    expect((await priceOf('ETH')).price).toBe(3100);
    expect((await priceOf('EURUSD')).price).toBe(1.09);
    expect((await priceOf('OLD')).price).toBe(5); // no es del usuario
  });

  test('si el proveedor falla conserva el precio anterior (nunca escribe 0)', async () => {
    const user = await seedUserWithTickers(['BTC', 'AAPL']);
    fetchMock = installFetchMock([
      { match: /simple\/price/, status: 429, response: {} },
      { match: /twelvedata.com\/price/, response: { price: '0' } },
      { match: /quote\?symbol=EUR%2FUSD/, error: new Error('timeout') },
    ]);

    const result = await refreshAssetsForUsers({ userIds: [user.id], now: MARKET_OPEN });

    expect(result.updated).toBe(0);
    expect(result.failed).toBe(3);
    expect(result.failures.map((f) => f.ticker).sort()).toEqual(['AAPL', 'BTC', 'EURUSD']);
    expect((await priceOf('BTC')).price).toBe(60000);
    expect((await priceOf('AAPL')).price).toBe(100);
    expect((await priceOf('EURUSD')).price).toBe(1.05);
  });

  test('en modo cron el respaldo omite acciones con mercado cerrado y assets inactivos', async () => {
    await seedUserWithTickers(['AAPL', 'OLD', 'BTC']);
    fetchMock = installFetchMock([
      { match: /simple\/price\?ids=bitcoin,ethereum/, response: { bitcoin: { usd: 70000 }, ethereum: { usd: 3200 } } },
      { match: /quote\?symbol=EUR%2FUSD/, response: { close: '1.1' } },
    ]);

    const result = await refreshAssetsForUsers({ isCronJob: true, now: MARKET_CLOSED });

    expect(result.marketStatus).toBe('Mercado US CERRADO');
    // El cron recorre todos los assets, los siga alguien o no: BTC, ETH y EURUSD
    expect(result.total).toBe(3);
    expect(result.updated).toBe(3);
    expect(fetchMock.calls.some((c) => c.url.includes('twelvedata.com/price'))).toBe(false);
    expect((await priceOf('AAPL')).price).toBe(100);
    expect((await priceOf('OLD')).price).toBe(5);
    expect((await priceOf('BTC')).price).toBe(70000);
    expect((await priceOf('ETH')).price).toBe(3200);
  });

  test('en modo cron el respaldo solo vuelve a pedir un activo pasados 20 minutos; el forex, siempre', async () => {
    await seedUserWithTickers(['AAPL', 'BTC']);
    const minutesAgo = (minutes) => Math.floor((MARKET_OPEN.getTime() - minutes * 60_000) / 1000);
    await query('UPDATE assets SET last_updated = ?', [minutesAgo(5)]);
    await query('UPDATE assets SET last_updated = ? WHERE ticker IN (?, ?)', [minutesAgo(20), 'MSFT', 'ETH']);
    fetchMock = installFetchMock([
      // Solo MSFT y ETH: si entrara alguno más, la URL sería distinta y el mock fallaría
      { match: /twelvedata.com\/price\?symbol=MSFT&/, response: { price: '215' } },
      { match: /simple\/price\?ids=ethereum&/, response: { ethereum: { usd: 3300 } } },
      { match: /quote\?symbol=EUR%2FUSD/, response: { close: '1.12' } },
    ]);

    const result = await refreshAssetsForUsers({ isCronJob: true, now: MARKET_OPEN });

    expect(result.updated).toBe(3);
    expect(result.failed).toBe(0);
    expect((await priceOf('MSFT')).price).toBe(215);
    expect((await priceOf('ETH')).price).toBe(3300);
    expect((await priceOf('EURUSD')).price).toBe(1.12);
    expect((await priceOf('AAPL')).price).toBe(100);
    expect((await priceOf('BTC')).price).toBe(60000);
  });

  test('refresco manual actualiza acciones aunque el mercado esté cerrado', async () => {
    const user = await seedUserWithTickers(['AAPL']);
    fetchMock = installFetchMock([
      { match: /twelvedata.com\/price\?symbol=AAPL/, response: { price: '123' } },
      { match: /quote\?symbol=EUR%2FUSD/, response: { close: '1.1' } },
    ]);

    const result = await refreshAssetsForUsers({ userIds: [user.id], now: MARKET_CLOSED });
    expect(result.updated).toBe(2);
    expect((await priceOf('AAPL')).price).toBe(123);
  });

  test('refresco manual omite los assets inactivos (posiciones cerradas) sin gastar cupo en ellos', async () => {
    const user = await seedUserWithTickers(['AAPL', 'OLD']);
    fetchMock = installFetchMock([
      // Solo AAPL: si OLD entrara en el lote, la URL sería distinta y el mock fallaría
      { match: /twelvedata.com\/price\?symbol=AAPL&/, response: { price: '130' } },
      { match: /quote\?symbol=EUR%2FUSD/, response: { close: '1.1' } },
    ]);

    const result = await refreshAssetsForUsers({ userIds: [user.id], now: MARKET_OPEN });

    expect(result.total).toBe(2); // AAPL + EURUSD
    expect(result.updated).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.deferred).toBe(0);
    expect((await priceOf('AAPL')).price).toBe(130);
    expect((await priceOf('OLD')).price).toBe(5);
  });

  test('refresco manual sí actualiza un asset inactivo que el usuario tiene en watchlist, y siempre el forex', async () => {
    const user = await seedUserWithTickers(['AAPL']);
    await db.insert(watchlist).values({ userId: user.id, assetTicker: 'OLD', addedAt: new Date() });
    await query('UPDATE assets SET is_active = 0 WHERE ticker = ?', ['EURUSD']);
    fetchMock = installFetchMock([
      {
        match: /twelvedata.com\/price\?symbol=(AAPL%2COLD|OLD%2CAAPL)&/,
        response: { AAPL: { price: '130' }, OLD: { price: '6' } },
      },
      { match: /quote\?symbol=EUR%2FUSD/, response: { close: '1.1' } },
    ]);

    const result = await refreshAssetsForUsers({ userIds: [user.id], now: MARKET_OPEN });

    expect(result.updated).toBe(3);
    expect((await priceOf('OLD')).price).toBe(6);
    expect((await priceOf('EURUSD')).price).toBe(1.1);
  });

  test('refresco manual con todo inactivo no llama a ningún proveedor', async () => {
    const user = await seedUserWithTickers(['OLD']);
    await query('DELETE FROM assets WHERE ticker = ?', ['EURUSD']);
    fetchMock = installFetchMock([]);

    const result = await refreshAssetsForUsers({ userIds: [user.id], now: MARKET_OPEN });

    expect(result.message).toBe('No hay activos para actualizar');
    expect(result.total).toBe(0);
    expect(fetchMock.calls).toHaveLength(0);
  });

  test('sin usuarios o sin transacciones devuelve mensajes informativos', async () => {
    expect((await refreshAssetsForUsers({ isCronJob: true })).message).toBe('No hay usuarios en el sistema');
    const { user } = await createTestUser();
    expect((await refreshAssetsForUsers({ userIds: [user.id] })).message).toBe('No hay activos para actualizar');
    await expect(refreshAssetsForUsers({ userIds: [] })).rejects.toThrow('User ID requerido');
  });

  test('cron con solo acciones, mercado cerrado y sin proveedor principal no llama a nadie', async () => {
    await seedUserWithTickers(['AAPL']);
    await query('DELETE FROM assets WHERE type <> ?', ['STOCK']);
    fetchMock = installFetchMock([]);

    const result = await refreshAssetsForUsers({ isCronJob: true, now: MARKET_CLOSED });
    expect(result.message).toBe('Mercado cerrado, no se actualizaron acciones');
    expect(result.skipped).toBe(2); // AAPL y MSFT; OLD está inactivo
    expect(fetchMock.calls).toHaveLength(0);
  });
});

describe('refreshAssetsForUsers con el proveedor principal (Alpaca)', () => {
  const NOW = MARKET_OPEN.getTime();
  const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
  const trade = (price, minutesAgo, conditions = ['@']) => ({ p: price, t: ago(minutesAgo), c: conditions });
  const quote = (bid, ask, minutesAgo = 0) => ({ bp: bid, ap: ask, t: ago(minutesAgo) });

  /** Rutas de Alpaca: `live` es el feed iex, `consolidated` el delayed_sip y `crypto` los pares contra USD */
  const alpacaRoutes = ({ live = {}, consolidated = {}, crypto = {}, status = 200 } = {}) => [
    { match: /alpaca\.markets\/v2\/stocks\/snapshots\?.*feed=iex/, status, response: live },
    { match: /alpaca\.markets\/v2\/stocks\/snapshots\?.*feed=delayed_sip/, status, response: consolidated },
    { match: /alpaca\.markets\/v1beta3\/crypto\/us\/snapshots/, status, response: { snapshots: crypto } },
  ];
  const forex = { match: /quote\?symbol=EUR%2FUSD/, response: { close: '1.1' } };
  const alpacaCalls = () => fetchMock.calls.filter((c) => c.url.includes('alpaca.markets'));
  const status = async () => (await query('SELECT * FROM provider_status WHERE provider = ?', ['alpaca']))[0];

  beforeEach(() => {
    process.env.ALPACA_API_KEY = 'test-alpaca-key';
    process.env.ALPACA_API_SECRET = 'test-alpaca-secret';
  });
  afterEach(() => {
    process.env.ALPACA_API_KEY = '';
    process.env.ALPACA_API_SECRET = '';
  });

  test('el cron pide todos los assets a Alpaca, activos o no; el forex va a Twelve Data', async () => {
    await seedUserWithTickers(['AAPL']);
    fetchMock = installFetchMock([
      ...alpacaRoutes({
        live: {
          AAPL: { latestTrade: trade(111.5, 1) }, // operación reciente: precio al segundo
          MSFT: { latestTrade: trade(205, 40) }, // IEX lleva 40 minutos sin operar: manda el consolidado
          OLD: { latestTrade: trade(9, 2, ['@', 'T']) }, // fuera de horario: no fija el precio
        },
        consolidated: {
          AAPL: { dailyBar: { c: 110.9 } },
          MSFT: { dailyBar: { c: 207.25 } },
          OLD: { dailyBar: { c: 5.4 } },
        },
        crypto: {
          'BTC/USD': { latestQuote: quote(64990, 65010), latestTrade: trade(64000, 90) },
          'ETH/USD': { latestQuote: quote(3100, 3102) },
        },
      }),
      forex,
    ]);

    const result = await refreshAssetsForUsers({ isCronJob: true, now: MARKET_OPEN });

    expect(result.success).toBe(true);
    expect(result.total).toBe(6);
    expect(result.updated).toBe(6);
    expect(result.primary).toBe(5);
    expect(result.primaryError).toBeUndefined();
    expect((await priceOf('AAPL')).price).toBe(111.5);
    expect((await priceOf('MSFT')).price).toBe(207.25);
    expect((await priceOf('OLD')).price).toBe(5.4);
    expect((await priceOf('BTC')).price).toBe(65000);
    expect((await priceOf('ETH')).price).toBe(3101);
    expect((await priceOf('EURUSD')).price).toBe(1.1);

    // Dos peticiones de acciones (una por feed), una de cripto y el forex; el respaldo no se toca
    expect(alpacaCalls()).toHaveLength(3);
    expect(fetchMock.calls).toHaveLength(4);
    expect(alpacaCalls()[0].init.headers['APCA-API-KEY-ID']).toBe('test-alpaca-key');
    expect(alpacaCalls().every((c) => !c.url.includes('test-alpaca'))).toBe(true);

    const row = await status();
    expect(Number(row.consecutive_failures)).toBe(0);
    expect(row.failing_since).toBeNull();
    expect(Number(row.last_success_at)).toBe(Math.floor(NOW / 1000));
  });

  test('con el mercado cerrado también pide las acciones y guarda el cierre oficial, no lo de fuera de horario', async () => {
    await seedUserWithTickers(['AAPL']);
    await query('DELETE FROM assets WHERE type = ?', ['CRYPTO']);
    fetchMock = installFetchMock([
      ...alpacaRoutes({
        live: {
          // Domingo: lo último de IEX es una operación del viernes tras el cierre
          AAPL: { latestTrade: { p: 339.27, t: '2026-11-13T21:18:55Z', c: ['@', 'T'] }, dailyBar: { c: 338.5 } },
          MSFT: { latestTrade: { p: 439.73, t: '2026-11-13T20:59:59Z', c: ['@'] }, dailyBar: { c: 439.73 } },
        },
        consolidated: {
          AAPL: { latestTrade: { p: 339.46, t: '2026-11-14T00:59:33Z', c: ['@', 'T'] }, dailyBar: { c: 338.65 } },
          MSFT: { latestTrade: { p: 441.49, t: '2026-11-14T00:59:50Z', c: ['@', 'T'] }, dailyBar: { c: 439.91 } },
        },
      }),
      forex,
    ]);

    const result = await refreshAssetsForUsers({ isCronJob: true, now: MARKET_CLOSED });

    expect(result.marketStatus).toBe('Mercado US CERRADO');
    expect(result.primary).toBe(2);
    expect((await priceOf('AAPL')).price).toBe(338.65);
    expect((await priceOf('MSFT')).price).toBe(439.91);
    // Los dos feeds de acciones y el forex: el respaldo no interviene
    expect(fetchMock.calls).toHaveLength(3);
  });

  test('lo que Alpaca no cubre pasa al respaldo sin contar como fallo de Alpaca', async () => {
    await seedAssets([
      { ticker: 'BNB', type: 'CRYPTO', currentPrice: 400 },
      { ticker: 'DORMIDA', type: 'CRYPTO', currentPrice: 2, isActive: false },
      { ticker: 'RARA', currentPrice: 10 },
      { ticker: 'SPX', type: 'INDEX', currentPrice: 5000 },
    ]);
    await seedUserWithTickers(['AAPL']);
    fetchMock = installFetchMock([
      ...alpacaRoutes({
        live: { AAPL: { latestTrade: trade(111, 0) }, MSFT: { latestTrade: trade(205, 0) }, OLD: { latestTrade: trade(6, 0) } },
        crypto: {
          'BTC/USD': { latestQuote: quote(64990, 65010) },
          'ETH/USD': { latestQuote: quote(3100, 3102) },
          // Par que Alpaca ya no negocia: devuelve datos de hace años, que no valen
          'BNB/USD': { latestQuote: quote(0, 0, 2_000_000), latestTrade: trade(20, 2_000_000) },
        },
      }),
      { match: /twelvedata.com\/price\?symbol=(RARA%2CSPX|SPX%2CRARA)&/, response: { RARA: { price: '11' }, SPX: { price: '5100' } } },
      { match: /simple\/price\?ids=binancecoin&/, response: { binancecoin: { usd: 410 } } },
      forex,
    ]);

    const result = await refreshAssetsForUsers({ isCronJob: true, now: MARKET_OPEN });

    expect(result.updated).toBe(9);
    expect(result.failed).toBe(0);
    expect(result.primary).toBe(5);
    expect((await priceOf('RARA')).price).toBe(11);
    expect((await priceOf('SPX')).price).toBe(5100);
    expect((await priceOf('BNB')).price).toBe(410);
    expect((await priceOf('DORMIDA')).price).toBe(2); // inactiva: el respaldo no gasta en ella
    // El índice no se manda a Alpaca: su símbolo podría coincidir con el de una acción
    expect(alpacaCalls().some((c) => c.url.includes('SPX'))).toBe(false);
    expect(Number((await status()).consecutive_failures)).toBe(0);
  });

  test('si Alpaca cae, el respaldo actúa como antes y queda anotado el motivo', async () => {
    await seedUserWithTickers(['AAPL', 'BTC']);
    fetchMock = installFetchMock([
      ...alpacaRoutes({ status: 503 }),
      { match: /twelvedata.com\/price\?symbol=AAPL%2CMSFT&/, response: { AAPL: { price: '120' }, MSFT: { price: '220' } } },
      { match: /simple\/price\?ids=bitcoin,ethereum/, response: { bitcoin: { usd: 66000 }, ethereum: { usd: 3150 } } },
      forex,
    ]);

    const result = await refreshAssetsForUsers({ isCronJob: true, now: MARKET_OPEN });

    expect(result.success).toBe(true);
    expect(result.primary).toBe(0);
    expect(result.primaryError).toBe('acciones: HTTP 503 · cripto: HTTP 503');
    expect(result.updated).toBe(5); // AAPL, MSFT, BTC, ETH y EURUSD; OLD está inactivo
    expect((await priceOf('AAPL')).price).toBe(120);
    expect((await priceOf('BTC')).price).toBe(66000);
    expect((await priceOf('OLD')).price).toBe(5);

    const row = await status();
    expect(Number(row.consecutive_failures)).toBe(1);
    expect(Number(row.failing_since)).toBe(Math.floor(NOW / 1000));
    expect(row.last_error).toBe('acciones: HTTP 503 · cripto: HTTP 503');
  });

  test('el aviso de respaldo salta al tercer fallo seguido y desaparece cuando Alpaca vuelve', async () => {
    await seedUserWithTickers(['AAPL']);
    const down = [...alpacaRoutes({ status: 503 }), forex];
    const at = (minutes) => new Date(NOW + minutes * 60_000);

    fetchMock = installFetchMock(down);
    await refreshAssetsForUsers({ isCronJob: true, now: at(0) });
    await refreshAssetsForUsers({ isCronJob: true, now: at(5) });
    expect((await getPriceFeedStatus(at(6))).usingFallback).toBe(false);

    await refreshAssetsForUsers({ isCronJob: true, now: at(10) });
    const alert = await getPriceFeedStatus(at(11));
    expect(alert).toMatchObject({
      usingFallback: true,
      provider: 'Alpaca',
      reason: 'acciones: HTTP 503 · cripto: HTTP 503',
      since: at(0).toISOString(),
      consecutiveFailures: 3,
    });
    fetchMock.restore();

    fetchMock = installFetchMock([...alpacaRoutes({ live: { AAPL: { latestTrade: trade(111, -15) } } }), forex]);
    await refreshAssetsForUsers({ isCronJob: true, now: at(15) });
    const recovered = await getPriceFeedStatus(at(16));
    expect(recovered.usingFallback).toBe(false);
    expect(recovered.reason).toBeNull();
    expect(recovered.lastSuccessAt).toBe(new Date(Math.floor(at(15).getTime() / 1000) * 1000).toISOString());
  });

  test('con un solo feed de acciones caído sigue habiendo precios y no cuenta como fallo', async () => {
    const user = await seedUserWithTickers(['AAPL']);
    fetchMock = installFetchMock([
      { match: /stocks\/snapshots\?.*feed=iex/, status: 500, response: {} },
      { match: /stocks\/snapshots\?.*feed=delayed_sip/, response: { AAPL: { dailyBar: { c: 109 } } } },
      forex,
    ]);

    const result = await refreshAssetsForUsers({ userIds: [user.id], now: MARKET_OPEN });

    expect(result.primaryError).toBeUndefined();
    expect((await priceOf('AAPL')).price).toBe(109);
    expect(Number((await status()).consecutive_failures)).toBe(0);
  });

  test('el refresco manual pide a Alpaca solo lo que sigue el usuario, sin los inactivos', async () => {
    const user = await seedUserWithTickers(['AAPL', 'OLD', 'BTC']);
    fetchMock = installFetchMock([
      ...alpacaRoutes({
        live: { AAPL: { latestTrade: trade(112, 0) } },
        crypto: { 'BTC/USD': { latestQuote: quote(64990, 65010) } },
      }),
      forex,
    ]);

    const result = await refreshAssetsForUsers({ userIds: [user.id], now: MARKET_OPEN });

    expect(result.total).toBe(3); // AAPL, BTC y EURUSD
    expect(result.updated).toBe(3);
    const stockUrls = alpacaCalls().filter((c) => c.url.includes('/stocks/'));
    expect(stockUrls.every((c) => new URL(c.url).searchParams.get('symbols') === 'AAPL')).toBe(true);
    expect(new URL(alpacaCalls().find((c) => c.url.includes('/crypto/')).url).searchParams.get('symbols')).toBe('BTC/USD');
    expect((await priceOf('OLD')).price).toBe(5);
    expect((await priceOf('MSFT')).price).toBe(200);
  });

  test('sin claves de Alpaca los precios salen del respaldo y el motivo queda anotado', async () => {
    process.env.ALPACA_API_KEY = '';
    await seedUserWithTickers(['AAPL']);
    fetchMock = installFetchMock([
      { match: /twelvedata.com\/price\?symbol=AAPL%2CMSFT&/, response: { AAPL: { price: '120' }, MSFT: { price: '220' } } },
      { match: /simple\/price/, response: { bitcoin: { usd: 66000 }, ethereum: { usd: 3150 } } },
      forex,
    ]);

    const result = await refreshAssetsForUsers({ isCronJob: true, now: MARKET_OPEN });

    expect(result.updated).toBe(5);
    expect(alpacaCalls()).toHaveLength(0);
    expect((await status()).last_error).toMatch(/sin configurar/);
  });
});
