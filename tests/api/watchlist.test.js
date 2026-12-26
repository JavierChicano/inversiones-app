import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { GET as listWatchlist, POST as addToWatchlist } from '@/app/api/watchlist/route';
import { DELETE as deleteItem, PATCH as updateItem } from '@/app/api/watchlist/[id]/route';
import { createTestUser, query, resetDatabase, seedAssets } from '../helpers/db.js';
import { installFetchMock } from '../helpers/fetchMock.js';
import { call } from '../helpers/http.js';

let fetchMock;
beforeEach(resetDatabase);
afterEach(() => fetchMock?.restore());

describe('POST /api/watchlist', () => {
  test('crea el asset (infiriendo el tipo) y el item', async () => {
    const { user, authHeaders } = await createTestUser();
    fetchMock = installFetchMock([
      { match: /coins\/solana/, response: { name: 'Solana', market_data: { current_price: { usd: 150 } } } },
    ]);

    const { status, json } = await call(addToWatchlist, '/api/watchlist', { method: 'POST', headers: authHeaders, body: { assetTicker: 'sol', buyPrice: 100, notes: 'esperar' } });

    expect(status).toBe(201);
    expect(json.item).toMatchObject({ userId: user.id, assetTicker: 'SOL', buyPrice: 100, sellPrice: null, notes: 'esperar' });

    const [asset] = await query('SELECT * FROM assets WHERE ticker = ?', ['SOL']);
    expect(asset.type).toBe('CRYPTO');
    expect(asset.name).toBe('Solana');
  });

  test('si la API externa falla el asset se crea igualmente con datos básicos', async () => {
    const { authHeaders } = await createTestUser();
    fetchMock = installFetchMock([{ match: /.*/, status: 500, response: {} }]);

    const { status } = await call(addToWatchlist, '/api/watchlist', { method: 'POST', headers: authHeaders, body: { assetTicker: 'NVDA' } });
    expect(status).toBe(201);

    const [asset] = await query('SELECT * FROM assets WHERE ticker = ?', ['NVDA']);
    expect(asset.type).toBe('STOCK');
    expect(Number(asset.current_price)).toBe(0);
  });

  test('validaciones y autenticación', async () => {
    const { authHeaders } = await createTestUser();
    expect((await call(addToWatchlist, '/api/watchlist', { method: 'POST', headers: authHeaders, body: {} })).status).toBe(400);
    expect((await call(addToWatchlist, '/api/watchlist', { method: 'POST', headers: authHeaders, body: { assetTicker: 'AAPL', sellPrice: -5 } })).status).toBe(400);
    expect((await call(addToWatchlist, '/api/watchlist', { method: 'POST', headers: authHeaders, body: { assetTicker: 'AAPL', buyPrice: 200, sellPrice: 100 } })).status).toBe(400);
    expect((await call(addToWatchlist, '/api/watchlist', { method: 'POST', body: { assetTicker: 'AAPL' } })).status).toBe(401);
  });
});

describe('GET /api/watchlist', () => {
  test('devuelve el precio actual y los dos precios, cada uno opcional', async () => {
    const { authHeaders } = await createTestUser();
    await seedAssets([
      { ticker: 'AAPL', type: 'STOCK', currentPrice: 90, name: 'Apple' },
      { ticker: 'MSFT', type: 'STOCK', currentPrice: 300, name: 'Microsoft' },
    ]);
    await call(addToWatchlist, '/api/watchlist', { method: 'POST', headers: authHeaders, body: { assetTicker: 'AAPL', buyPrice: 80, sellPrice: 100 } });
    await call(addToWatchlist, '/api/watchlist', { method: 'POST', headers: authHeaders, body: { assetTicker: 'MSFT' } });

    const { status, json } = await call(listWatchlist, '/api/watchlist', { headers: authHeaders });
    expect(status).toBe(200);
    expect(json.watchlist).toHaveLength(2);
    expect(json.watchlist.find((i) => i.assetTicker === 'AAPL')).toMatchObject({ name: 'Apple', type: 'STOCK', currentPrice: 90, buyPrice: 80, sellPrice: 100 });
    expect(json.watchlist.find((i) => i.assetTicker === 'MSFT')).toMatchObject({ currentPrice: 300, buyPrice: null, sellPrice: null });
  });

  test('trae las compras propias que siguen en cartera, sin las recompensas', async () => {
    const { user, authHeaders } = await createTestUser();
    const other = await createTestUser();
    await seedAssets([{ ticker: 'SOL', type: 'CRYPTO', currentPrice: 90 }]);
    const add = (userId, type, quantity, price, day) =>
      query('INSERT INTO transactions (user_id, asset_ticker, type, quantity, price_per_unit, fees, date) VALUES (?, ?, ?, ?, ?, 0, ?)', [userId, 'SOL', type, quantity, price, Date.UTC(2026, 0, day) / 1000]);
    await add(user.id, 'BUY', 2, 70, 1);
    await add(user.id, 'BUY', 3, 100, 2);
    await add(user.id, 'BUY', 1, 0, 3);
    await add(user.id, 'SELL', 4, 120, 4); // se van la recompensa, la de 70 y una de las de 100
    await add(other.user.id, 'BUY', 1, 55, 1);
    await call(addToWatchlist, '/api/watchlist', { method: 'POST', headers: authHeaders, body: { assetTicker: 'SOL' } });

    const { json } = await call(listWatchlist, '/api/watchlist', { headers: authHeaders });
    expect(json.watchlist[0].purchases).toMatchObject([{ price: 100, quantity: 2 }]);
  });

  test('un objetivo guardado antes de tener dos precios es el de venta', async () => {
    const { user, authHeaders } = await createTestUser();
    await seedAssets([{ ticker: 'AAPL', currentPrice: 90 }]);
    await query('INSERT INTO watchlist (user_id, asset_ticker, target_price) VALUES (?, ?, ?)', [user.id, 'AAPL', 110]);

    const { json } = await call(listWatchlist, '/api/watchlist', { headers: authHeaders });
    expect(json.watchlist[0]).toMatchObject({ buyPrice: null, sellPrice: 110 });
  });
});

describe('/api/watchlist/[id]', () => {
  test('PATCH y DELETE solo sobre items propios', async () => {
    const owner = await createTestUser();
    const other = await createTestUser();
    await seedAssets([{ ticker: 'AAPL', currentPrice: 90 }]);
    const created = await call(addToWatchlist, '/api/watchlist', { method: 'POST', headers: owner.authHeaders, body: { assetTicker: 'AAPL', sellPrice: 100 } });
    const id = created.json.item.id;
    const params = { id: String(id) };

    const updated = await call(updateItem, `/api/watchlist/${id}`, { method: 'PATCH', headers: owner.authHeaders, body: { buyPrice: 80, notes: 'bajada' } }, params);
    expect(updated.status).toBe(200);
    expect(updated.json.item).toMatchObject({ id, buyPrice: 80, sellPrice: 100, notes: 'bajada' });

    const cleared = await call(updateItem, `/api/watchlist/${id}`, { method: 'PATCH', headers: owner.authHeaders, body: { sellPrice: null } }, params);
    expect(cleared.json.item).toMatchObject({ buyPrice: 80, sellPrice: null });

    // Un solo precio también se compara con el que ya estaba guardado
    const crossed = await call(updateItem, `/api/watchlist/${id}`, { method: 'PATCH', headers: owner.authHeaders, body: { sellPrice: 70 } }, params);
    expect(crossed.status).toBe(400);
    expect(crossed.json.error).toBe('El precio de compra debe ser menor que el de venta');

    expect((await call(updateItem, `/api/watchlist/${id}`, { method: 'PATCH', headers: owner.authHeaders, body: {} }, params)).status).toBe(400);
    expect((await call(updateItem, `/api/watchlist/${id}`, { method: 'PATCH', headers: other.authHeaders, body: { notes: 'x' } }, params)).status).toBe(404);
    expect((await call(deleteItem, `/api/watchlist/${id}`, { method: 'DELETE', headers: other.authHeaders }, params)).status).toBe(404);
    expect((await call(deleteItem, `/api/watchlist/${id}`, { method: 'DELETE', headers: owner.authHeaders }, params)).status).toBe(200);
    expect((await call(deleteItem, `/api/watchlist/${id}`, { method: 'DELETE', headers: owner.authHeaders }, params)).status).toBe(404);
    expect((await call(deleteItem, '/api/watchlist/x', { method: 'DELETE', headers: owner.authHeaders }, { id: 'x' })).status).toBe(400);
  });
});
