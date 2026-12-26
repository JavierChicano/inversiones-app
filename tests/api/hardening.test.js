/**
 * Comportamientos añadidos al endurecer la app: revocación de sesiones, límites de intentos,
 * ventas cubiertas, cron robusto y reparto del cupo de Twelve Data.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { NextRequest } from 'next/server';
import { db } from '@/lib/db/index';
import { portfolioSnapshots, transactions, watchlist } from '@/lib/db/schema';
import { POST as register } from '@/app/api/auth/register/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { GET as verifyGet } from '@/app/api/auth/verify/route';
import { POST as changePassword } from '@/app/api/auth/change-password/route';
import { GET as listTransactions, POST as createTransaction } from '@/app/api/transactions/route';
import { DELETE as deleteTransaction, PUT as updateTransaction } from '@/app/api/transactions/[id]/route';
import { POST as snapshot } from '@/app/api/cronjobs/snapshot/route';
import { POST as refreshAssets } from '@/app/api/cronjobs/refresh-assets/route';
import { POST as refreshUser } from '@/app/api/assets/refresh-user/route';
import { GET as dashboardStats } from '@/app/api/dashboard/stats/route';
import { REPORT_CSP } from '@/app/api/reports/[id]/view/route';
import { refreshAssetsForUsers, sortByStaleness } from '@/lib/services/assetRefresh.service';
import { getRateLimit, hitRateLimit, purgeStaleRateLimits, reserveRateLimit, resetRateLimit } from '@/lib/rateLimit';
import { generateToken, verifyToken } from '@/lib/auth/jwt';
import { createTestUser, query, resetDatabase, seedAssets } from '../helpers/db.js';
import { installFetchMock } from '../helpers/fetchMock.js';
import { call } from '../helpers/http.js';

const cronHeaders = { Authorization: 'Bearer test-cron-secret' };
let fetchMock;

beforeEach(resetDatabase);
afterEach(() => fetchMock?.restore());

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

async function buy(userId, ticker, quantity, price = 100, date = '2025-01-01') {
  const [row] = await db
    .insert(transactions)
    .values({ userId, assetTicker: ticker, type: 'BUY', quantity, pricePerUnit: price, fees: 0, date: new Date(date), createdAt: new Date() })
    .returning();
  return row;
}

async function sell(userId, ticker, quantity, price = 120, date = '2025-02-01') {
  const [row] = await db
    .insert(transactions)
    .values({ userId, assetTicker: ticker, type: 'SELL', quantity, pricePerUnit: price, fees: 0, date: new Date(date), createdAt: new Date() })
    .returning();
  return row;
}

describe('sesiones', () => {
  test('un token de un usuario que ya no existe deja de autorizar', async () => {
    const { user, authHeaders } = await createTestUser();
    expect((await call(listTransactions, '/api/transactions', { headers: authHeaders })).status).toBe(200);

    await query('DELETE FROM users WHERE id = ?', [user.id]);
    expect((await call(listTransactions, '/api/transactions', { headers: authHeaders })).status).toBe(401);
  });

  test('cerrar sesión revoca ese token, pero no las demás sesiones del usuario', async () => {
    const { user, token } = await createTestUser();
    const otherSession = generateToken({ userId: user.id, email: user.email, session: 'otro-dispositivo' });

    const response = await logout(new NextRequest('http://localhost:3000/api/auth/logout', { method: 'POST', headers: bearer(token) }));
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toMatch(/auth_token=;.*Max-Age=0/);

    expect((await call(verifyGet, '/api/auth/verify', { headers: bearer(token) })).status).toBe(401);
    expect((await call(listTransactions, '/api/transactions', { headers: bearer(token) })).status).toBe(401);
    expect((await call(listTransactions, '/api/transactions', { headers: bearer(otherSession) })).status).toBe(200);

    // En la base de datos solo queda la huella, nunca el token
    const rows = await query('SELECT token_hash FROM revoked_tokens');
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toHaveLength(64);
    expect(rows[0].token_hash).not.toBe(token);
  });

  test('logout también revoca el token que llega en la cookie e ignora tokens falsos', async () => {
    const { token } = await createTestUser();

    await logout(new NextRequest('http://localhost:3000/api/auth/logout', { method: 'POST', headers: { cookie: `auth_token=${token}` } }));
    expect((await call(verifyGet, '/api/auth/verify', { headers: bearer(token) })).status).toBe(401);

    await logout(new NextRequest('http://localhost:3000/api/auth/logout', { method: 'POST', headers: bearer('no-es-un-token') }));
    expect(await query('SELECT token_hash FROM revoked_tokens')).toHaveLength(1);
  });

  test('cambiar la contraseña invalida los tokens anteriores y entrega uno nuevo', async () => {
    const { user, token } = await createTestUser({ email: 'pw@test.com', password: 'secret123' });
    const otherSession = generateToken({ userId: user.id, email: user.email, session: 'otro-dispositivo' });

    const request = new NextRequest('http://localhost:3000/api/auth/change-password', {
      method: 'POST',
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'secret123', newPassword: 'newpass456', confirmPassword: 'newpass456' }),
    });
    const response = await changePassword(request);
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(verifyToken(json.token).userId).toBe(user.id);
    expect(response.headers.get('set-cookie')).toContain(`auth_token=${json.token}`);

    // Ni el token con el que se hizo el cambio ni el de otro dispositivo sirven ya
    expect((await call(listTransactions, '/api/transactions', { headers: bearer(token) })).status).toBe(401);
    expect((await call(listTransactions, '/api/transactions', { headers: bearer(otherSession) })).status).toBe(401);
    expect((await call(verifyGet, '/api/auth/verify', { headers: bearer(token) })).status).toBe(401);

    // El nuevo sí, y un login posterior también
    expect((await call(listTransactions, '/api/transactions', { headers: bearer(json.token) })).status).toBe(200);
    const fresh = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'pw@test.com', password: 'newpass456' } });
    expect(fresh.status).toBe(200);
  });
});

describe('límites de intentos', () => {
  test('login: tras 10 contraseñas fallidas responde 429 aunque la siguiente sea correcta', async () => {
    await createTestUser({ email: 'victima@test.com', password: 'secret123' });
    await createTestUser({ email: 'otra@test.com', password: 'secret123' });

    for (let i = 0; i < 10; i += 1) {
      const wrong = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'victima@test.com', password: 'mala' } });
      expect(wrong.status).toBe(401);
    }

    const request = new Request('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'victima@test.com', password: 'secret123' }),
    });
    const blocked = await login(request);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await blocked.json()).error).toMatch(/Demasiados intentos/);

    // Otro email desde la misma IP sigue pudiendo entrar (el cupo por IP es más amplio)
    const other = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'otra@test.com', password: 'secret123' } });
    expect(other.status).toBe(200);
  });

  const loginFrom = (ip, email, password) =>
    call(login, '/api/auth/login', { method: 'POST', headers: { 'x-forwarded-for': ip }, body: { email, password } });

  test('login: una ráfaga de peticiones simultáneas no prueba más contraseñas que el cupo', async () => {
    await createTestUser({ email: 'victima@test.com', password: 'secret123' });

    const burst = await Promise.all(
      Array.from({ length: 40 }, (_, i) => loginFrom('9.9.9.9', 'victima@test.com', `intento-${i}`))
    );

    // Solo 10 llegan a comprobar la contraseña (401); el resto se rechaza antes de verificarla
    expect(burst.filter((r) => r.status === 401)).toHaveLength(10);
    expect(burst.filter((r) => r.status === 429)).toHaveLength(30);
  });

  test('login: quien agota el cupo desde su IP no deja fuera al dueño de la cuenta', async () => {
    await createTestUser({ email: 'victima@test.com', password: 'secret123' });

    for (let i = 0; i < 25; i += 1) await loginFrom('9.9.9.9', 'victima@test.com', 'mala');
    expect((await loginFrom('9.9.9.9', 'victima@test.com', 'secret123')).status).toBe(429);

    // Los intentos rechazados por el cupo de IP + email no gastan el tope general del email
    const [general] = await query('SELECT count FROM rate_limits WHERE key = ?', ['login-email:victima@test.com']);
    expect(Number(general.count)).toBe(10);

    expect((await loginFrom('1.1.1.1', 'victima@test.com', 'secret123')).status).toBe(200);
  });

  test('login: el tope general por email frena un ataque repartido entre muchas IP', async () => {
    await createTestUser({ email: 'victima@test.com', password: 'secret123' });

    await hitRateLimit('login-email:victima@test.com', { windowMs: 15 * 60_000, amount: 99 });
    expect((await loginFrom('2.2.2.2', 'victima@test.com', 'mala')).status).toBe(401); // intento nº 100
    expect((await loginFrom('3.3.3.3', 'victima@test.com', 'secret123')).status).toBe(429);
  });

  test('login: un acierto no gasta los topes generales', async () => {
    await createTestUser({ email: 'habitual@test.com', password: 'secret123' });

    for (let i = 0; i < 3; i += 1) {
      expect((await loginFrom('4.4.4.4', 'habitual@test.com', 'secret123')).status).toBe(200);
    }

    const rows = await query('SELECT key, count FROM rate_limits ORDER BY key');
    expect(rows.map((row) => [row.key, Number(row.count)])).toEqual([
      ['login-email:habitual@test.com', 0],
      ['login-ip:4.4.4.4', 0],
    ]);
  });

  test('login: un email imposible o una IP manipulada no dejan claves arbitrarias en la base de datos', async () => {
    const huge = await loginFrom('5.5.5.5', `${'a'.repeat(5000)}@test.com`, 'x');
    expect(huge.status).toBe(401);
    expect(huge.json.error).toBe('Credenciales inválidas');
    expect((await loginFrom('5.5.5.5', 'sin-arroba', 'x')).status).toBe(401);
    expect(await query('SELECT key FROM rate_limits')).toHaveLength(0);

    await loginFrom(`<script>${'x'.repeat(500)}`, 'nadie@test.com', 'mala');
    const keys = (await query('SELECT key FROM rate_limits ORDER BY key')).map((row) => row.key);
    expect(keys).toEqual(['login-email:nadie@test.com', 'login-ip:unknown', 'login-pair:unknown nadie@test.com']);
  });

  test('los contadores de ventanas antiguas se borran (a mano y desde el cron de snapshots)', async () => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    await hitRateLimit('antiguo', { windowMs: 60_000, now: now - 2 * day });
    await hitRateLimit('reciente', { windowMs: 60_000, now });

    await purgeStaleRateLimits({ now });
    expect((await query('SELECT key FROM rate_limits')).map((row) => row.key)).toEqual(['reciente']);

    await hitRateLimit('antiguo', { windowMs: 60_000, now: now - 2 * day });
    expect((await call(snapshot, '/api/cronjobs/snapshot', { method: 'POST', headers: cronHeaders })).status).toBe(200);
    expect((await query('SELECT key FROM rate_limits')).map((row) => row.key)).toEqual(['reciente']);
  });

  test('login: un acierto reinicia el contador del email', async () => {
    await createTestUser({ email: 'despiste@test.com', password: 'secret123' });

    for (let i = 0; i < 9; i += 1) {
      await call(login, '/api/auth/login', { method: 'POST', body: { email: 'despiste@test.com', password: 'mala' } });
    }
    expect((await call(login, '/api/auth/login', { method: 'POST', body: { email: 'despiste@test.com', password: 'secret123' } })).status).toBe(200);

    for (let i = 0; i < 9; i += 1) {
      const wrong = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'despiste@test.com', password: 'mala' } });
      expect(wrong.status).toBe(401);
    }
  });

  test('registro: se puede desactivar, tiene cupo por IP y dos altas simultáneas dan 409', async () => {
    const body = (email) => ({ method: 'POST', body: { email, password: 'secret123' } });

    process.env.REGISTRATION_DISABLED = 'true';
    expect((await call(register, '/api/auth/register', body('cerrado@test.com'))).status).toBe(403);
    delete process.env.REGISTRATION_DISABLED;

    const simultaneous = await Promise.all([
      call(register, '/api/auth/register', body('gemelo@test.com')),
      call(register, '/api/auth/register', body('gemelo@test.com')),
      call(register, '/api/auth/register', body('gemelo@test.com')),
    ]);
    expect(simultaneous.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await query('SELECT id FROM users WHERE email = ?', ['gemelo@test.com'])).toHaveLength(1);

    await resetRateLimit('register-ip:unknown');
    for (let i = 0; i < 5; i += 1) {
      expect((await call(register, '/api/auth/register', body(`nuevo${i}@test.com`))).status).toBe(201);
    }
    expect((await call(register, '/api/auth/register', body('nuevo6@test.com'))).status).toBe(429);
  });

  test('cambio de contraseña: 5 contraseñas actuales incorrectas bloquean el sexto intento', async () => {
    const { authHeaders } = await createTestUser({ password: 'secret123' });
    const attempt = (currentPassword) =>
      call(changePassword, '/api/auth/change-password', {
        method: 'POST',
        headers: authHeaders,
        body: { currentPassword, newPassword: 'newpass456', confirmPassword: 'newpass456' },
      });

    for (let i = 0; i < 5; i += 1) expect((await attempt('mala')).status).toBe(401);
    expect((await attempt('secret123')).status).toBe(429);
  });

  test('refresco manual de precios: 3 por minuto y usuario', async () => {
    const { authHeaders } = await createTestUser();

    for (let i = 0; i < 3; i += 1) {
      expect((await call(refreshUser, '/api/assets/refresh-user', { method: 'POST', headers: authHeaders })).status).toBe(200);
    }
    expect((await call(refreshUser, '/api/assets/refresh-user', { method: 'POST', headers: authHeaders })).status).toBe(429);
  });

  test('el limitador reinicia la cuenta en cada ventana y reserva solo lo que queda', async () => {
    const minute = { limit: 8, windowMs: 60_000 };
    const t0 = Date.UTC(2026, 0, 1, 12, 0, 10);

    expect(await reserveRateLimit('cupo', 5, { ...minute, now: t0 })).toBe(5);
    expect(await reserveRateLimit('cupo', 5, { ...minute, now: t0 + 1000 })).toBe(3);
    expect(await reserveRateLimit('cupo', 5, { ...minute, now: t0 + 2000 })).toBe(0);
    expect((await getRateLimit('cupo', { ...minute, now: t0 + 3000 })).limited).toBe(true);

    // Minuto siguiente: cupo completo otra vez
    expect((await getRateLimit('cupo', { ...minute, now: t0 + 60_000 })).count).toBe(0);
    expect(await reserveRateLimit('cupo', 20, { ...minute, now: t0 + 60_000 })).toBe(8);

    await hitRateLimit('otro', { windowMs: 60_000, amount: 2, now: t0 });
    await hitRateLimit('otro', { windowMs: 60_000, now: t0 });
    expect((await getRateLimit('otro', { ...minute, now: t0 })).count).toBe(3);
    await resetRateLimit('otro');
    expect((await getRateLimit('otro', { ...minute, now: t0 })).count).toBe(0);
  });
});

describe('transacciones: las ventas deben estar cubiertas', () => {
  const sellBody = (overrides = {}) => ({ ticker: 'AAPL', type: 'SELL', assetType: 'STOCK', quantity: 4, pricePerUnit: 150, fees: 0, date: '2025-03-01', ...overrides });

  beforeEach(async () => {
    await seedAssets([{ ticker: 'AAPL', currentPrice: 100 }]);
  });

  test('POST rechaza vender más de lo que hay en cartera en esa fecha', async () => {
    const { user, authHeaders } = await createTestUser();
    await buy(user.id, 'AAPL', 10, 100, '2025-01-10');

    const tooMuch = await call(createTransaction, '/api/transactions', { method: 'POST', headers: authHeaders, body: sellBody({ quantity: 11 }) });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.json.error).toBe('No puedes vender 11 AAPL: en esa fecha solo tienes 10');

    const beforeBuying = await call(createTransaction, '/api/transactions', { method: 'POST', headers: authHeaders, body: sellBody({ quantity: 1, date: '2025-01-05' }) });
    expect(beforeBuying.status).toBe(400);
    expect(beforeBuying.json.error).toMatch(/solo tienes 0/);

    const partial = await call(createTransaction, '/api/transactions', { method: 'POST', headers: authHeaders, body: sellBody({ quantity: 4 }) });
    expect(partial.status).toBe(201);

    // Ya solo quedan 6: "vender el lote entero" otra vez no cuela
    const again = await call(createTransaction, '/api/transactions', { method: 'POST', headers: authHeaders, body: sellBody({ quantity: 10 }) });
    expect(again.status).toBe(400);
    expect(again.json.error).toMatch(/solo tienes 6/);

    const rest = await call(createTransaction, '/api/transactions', { method: 'POST', headers: authHeaders, body: sellBody({ quantity: 6 }) });
    expect(rest.status).toBe(201);
  });

  test('PUT y DELETE no pueden dejar ventas sin respaldo', async () => {
    const { user, authHeaders } = await createTestUser();
    const purchase = await buy(user.id, 'AAPL', 10, 100, '2025-01-10');
    const sale = await sell(user.id, 'AAPL', 6, 150, '2025-02-01');

    const grow = await call(updateTransaction, `/api/transactions/${sale.id}`, { method: 'PUT', headers: authHeaders, body: { quantity: 12 } }, { id: String(sale.id) });
    expect(grow.status).toBe(400);
    expect(grow.json.error).toMatch(/faltarían 2 AAPL/);

    const moveBuy = await call(updateTransaction, `/api/transactions/${purchase.id}`, { method: 'PUT', headers: authHeaders, body: { date: '2025-06-01' } }, { id: String(purchase.id) });
    expect(moveBuy.status).toBe(400);

    const shrinkBuy = await call(updateTransaction, `/api/transactions/${purchase.id}`, { method: 'PUT', headers: authHeaders, body: { quantity: 5 } }, { id: String(purchase.id) });
    expect(shrinkBuy.status).toBe(400);

    const removeBuy = await call(deleteTransaction, `/api/transactions/${purchase.id}`, { method: 'DELETE', headers: authHeaders }, { id: String(purchase.id) });
    expect(removeBuy.status).toBe(400);
    expect(removeBuy.json.error).toMatch(/hay ventas que dependen de ella/);
    expect(await query('SELECT id FROM transactions')).toHaveLength(2);

    // Cambios que sí son coherentes
    const fine = await call(updateTransaction, `/api/transactions/${sale.id}`, { method: 'PUT', headers: authHeaders, body: { quantity: 10, pricePerUnit: 160 } }, { id: String(sale.id) });
    expect(fine.status).toBe(200);

    expect((await call(deleteTransaction, `/api/transactions/${sale.id}`, { method: 'DELETE', headers: authHeaders }, { id: String(sale.id) })).status).toBe(200);
    expect((await call(deleteTransaction, `/api/transactions/${purchase.id}`, { method: 'DELETE', headers: authHeaders }, { id: String(purchase.id) })).status).toBe(200);
  });

  test('datos antiguos con ventas de más no impiden seguir operando ni corregirlos', async () => {
    const { user, authHeaders } = await createTestUser();
    await buy(user.id, 'AAPL', 10, 100, '2025-01-10');
    await sell(user.id, 'AAPL', 10, 120, '2025-02-01');
    const legacy = await sell(user.id, 'AAPL', 10, 130, '2025-02-02'); // sin cobertura, de antes de la validación

    const newBuy = await call(createTransaction, '/api/transactions', {
      method: 'POST',
      headers: authHeaders,
      body: { ticker: 'AAPL', type: 'BUY', assetType: 'STOCK', quantity: 3, pricePerUnit: 90, fees: 0, date: '2025-03-01' },
    });
    expect(newBuy.status).toBe(201);

    const fix = await call(updateTransaction, `/api/transactions/${legacy.id}`, { method: 'PUT', headers: authHeaders, body: { quantity: 1, date: '2025-03-02' } }, { id: String(legacy.id) });
    expect(fix.status).toBe(200);
  });

  test('operar con un asset desactivado lo reactiva', async () => {
    const { authHeaders } = await createTestUser();
    await query('UPDATE assets SET is_active = 0 WHERE ticker = ?', ['AAPL']);

    const created = await call(createTransaction, '/api/transactions', {
      method: 'POST',
      headers: authHeaders,
      body: { ticker: 'AAPL', type: 'BUY', assetType: 'STOCK', quantity: 1, pricePerUnit: 90, fees: 0, date: '2025-03-01' },
    });
    expect(created.status).toBe(201);
    expect(Number((await query('SELECT is_active FROM assets WHERE ticker = ?', ['AAPL']))[0].is_active)).toBe(1);
  });

  test('rechaza fechas absurdas o futuras e importes desorbitados', async () => {
    const { authHeaders } = await createTestUser();
    const post = (overrides) =>
      call(createTransaction, '/api/transactions', {
        method: 'POST',
        headers: authHeaders,
        body: { ticker: 'AAPL', type: 'BUY', assetType: 'STOCK', quantity: 1, pricePerUnit: 90, fees: 0, date: '2025-03-01', ...overrides },
      });

    expect((await post({ date: 20250115 })).status).toBe(400);
    expect((await post({ date: '15/01/2025' })).status).toBe(400);
    expect((await post({ date: '2999-01-01' })).status).toBe(400);
    expect((await post({ date: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString() })).json.error).toBe('La fecha no puede ser futura');
    expect((await post({ quantity: 1e308, pricePerUnit: 1e308 })).status).toBe(400);
    expect(await query('SELECT id FROM transactions')).toHaveLength(0);

    expect((await post({})).status).toBe(201);
  });
});

describe('cron de snapshots', () => {
  test('las ventas de más de un usuario no desactivan el asset que tiene otro', async () => {
    await seedAssets([
      { ticker: 'AAPL', currentPrice: 110 },
      { ticker: 'EURUSD', type: 'FIAT', currentPrice: 1.1 },
    ]);
    const holder = await createTestUser();
    const messy = await createTestUser();
    await buy(holder.user.id, 'AAPL', 7);
    await buy(messy.user.id, 'AAPL', 10, 100, '2025-01-10');
    await sell(messy.user.id, 'AAPL', 10, 120, '2025-02-01');
    await sell(messy.user.id, 'AAPL', 10, 130, '2025-02-02'); // dato antiguo sin cobertura: neto −10

    const { status, json } = await call(snapshot, '/api/cronjobs/snapshot', { method: 'POST', headers: cronHeaders });

    expect(status).toBe(200);
    expect(json.deactivatedTickers).toEqual([]);
    expect(Number((await query('SELECT is_active FROM assets WHERE ticker = ?', ['AAPL']))[0].is_active)).toBe(1);
  });

  test('una posición sin precio se guarda valorada a su coste, no a cero', async () => {
    await seedAssets([{ ticker: 'NUEVA', currentPrice: 0 }]);
    const { user } = await createTestUser();
    await buy(user.id, 'NUEVA', 5, 20);

    await call(snapshot, '/api/cronjobs/snapshot', { method: 'POST', headers: cronHeaders });

    const [row] = await query('SELECT total_invested, total_value FROM portfolio_snapshots');
    expect(Number(row.total_invested)).toBe(100);
    expect(Number(row.total_value)).toBe(100);
  });
});

describe('refresco de precios', () => {
  const T0 = new Date('2026-11-10T15:00:10Z');
  const T1 = new Date(T0.getTime() + 61_000);

  // Responde a /price con un precio para cada símbolo pedido (formato de Twelve Data)
  const priceRoute = {
    match: /twelvedata\.com\/price/,
    response: (url) => {
      const symbols = new URL(url).searchParams.get('symbol').split(',');
      if (symbols.length === 1) return { price: '10' };
      return Object.fromEntries(symbols.map((symbol) => [symbol, { price: '10' }]));
    },
  };
  const forexRoute = { match: /quote\?symbol=EUR%2FUSD/, response: { close: '1.2' } };

  async function updatedAt(ticker) {
    const [row] = await query('SELECT last_updated FROM assets WHERE ticker = ?', [ticker]);
    return Number(row.last_updated) * 1000;
  }

  test('sortByStaleness: primero los que no tienen precio, luego los más antiguos', () => {
    const order = sortByStaleness([
      { ticker: 'RECIENTE', currentPrice: 5, lastUpdated: new Date('2026-11-10T14:00:00Z') },
      { ticker: 'SIN_PRECIO', currentPrice: 0, lastUpdated: new Date('2026-11-10T14:30:00Z') },
      { ticker: 'ANTIGUO', currentPrice: 5, lastUpdated: new Date('2026-11-09T10:00:00Z') },
      { ticker: 'NUNCA', currentPrice: 5, lastUpdated: null },
    ]).map((asset) => asset.ticker);

    expect(order).toEqual(['SIN_PRECIO', 'NUNCA', 'ANTIGUO', 'RECIENTE']);
  });

  test('con más activos que créditos por minuto, los aplazados van los primeros en la siguiente ejecución', async () => {
    const stocks = Array.from({ length: 10 }, (_, i) => `S${String(i + 1).padStart(2, '0')}`);
    await seedAssets([
      ...stocks.map((ticker, i) => ({ ticker, currentPrice: 5, lastUpdated: new Date(Date.UTC(2026, 10, 9, 10, i)) })),
      { ticker: 'EURUSD', type: 'FIAT', currentPrice: 1.1, lastUpdated: new Date(Date.UTC(2026, 10, 9, 12)) },
    ]);
    const { user } = await createTestUser();
    for (const ticker of stocks) await buy(user.id, ticker, 1);
    fetchMock = installFetchMock([priceRoute, forexRoute]);

    const first = await refreshAssetsForUsers({ userIds: [user.id], now: T0 });

    expect(first.success).toBe(true);
    expect(first.updated).toBe(8); // el cupo del plan gratuito: 8 créditos por minuto
    expect(first.failed).toBe(0);
    expect(first.deferred).toBe(3);
    // El tipo de cambio va siempre el primero; después, las acciones más desactualizadas
    expect(first.deferredTickers).toEqual(['S08', 'S09', 'S10']);
    expect(await updatedAt('EURUSD')).toBe(T0.getTime());
    expect(await updatedAt('S01')).toBe(T0.getTime());
    expect(await updatedAt('S09')).toBeLessThan(T0.getTime());

    // Mismo minuto: ya no queda cupo, no se llama al proveedor y nadie figura como error
    const callsBefore = fetchMock.calls.length;
    const sameMinute = await refreshAssetsForUsers({ userIds: [user.id], now: new Date(T0.getTime() + 5000) });
    expect(sameMinute.updated).toBe(0);
    expect(sameMinute.failed).toBe(0);
    expect(sameMinute.deferred).toBe(11);
    expect(sameMinute.success).toBe(true);
    expect(fetchMock.calls.length).toBe(callsBefore);

    // Minuto siguiente: entran primero los tres que se quedaron fuera
    const second = await refreshAssetsForUsers({ userIds: [user.id], now: T1 });
    expect(second.updated).toBe(8);
    expect(await updatedAt('S08')).toBe(T1.getTime());
    expect(await updatedAt('S09')).toBe(T1.getTime());
    expect(await updatedAt('S10')).toBe(T1.getTime());
    expect(await updatedAt('EURUSD')).toBe(T1.getTime());
    expect(second.deferredTickers).toEqual(['S05', 'S06', 'S07']);
  });

  test('TWELVE_DATA_CREDITS_PER_MINUTE amplía el cupo', async () => {
    const stocks = Array.from({ length: 10 }, (_, i) => `S${String(i + 1).padStart(2, '0')}`);
    await seedAssets([...stocks.map((ticker) => ({ ticker, currentPrice: 5 })), { ticker: 'EURUSD', type: 'FIAT', currentPrice: 1.1 }]);
    const { user } = await createTestUser();
    for (const ticker of stocks) await buy(user.id, ticker, 1);
    fetchMock = installFetchMock([priceRoute, forexRoute]);

    process.env.TWELVE_DATA_CREDITS_PER_MINUTE = '55';
    const result = await refreshAssetsForUsers({ userIds: [user.id], now: T0 });
    delete process.env.TWELVE_DATA_CREDITS_PER_MINUTE;

    expect(result.updated).toBe(11);
    expect(result.deferred).toBe(0);
  });

  test('los activos que solo están en watchlist también se actualizan', async () => {
    await seedAssets([
      { ticker: 'MSFT', currentPrice: 200 },
      { ticker: 'EURUSD', type: 'FIAT', currentPrice: 1.1 },
    ]);
    const { user } = await createTestUser();
    await db.insert(watchlist).values({ userId: user.id, assetTicker: 'MSFT', sellPrice: 5, addedAt: new Date() });
    fetchMock = installFetchMock([priceRoute, forexRoute]);

    const result = await refreshAssetsForUsers({ userIds: [user.id], now: T0 });

    expect(result.updated).toBe(2);
    expect(Number((await query('SELECT current_price FROM assets WHERE ticker = ?', ['MSFT']))[0].current_price)).toBe(10);
  });

  test('si no se consigue ni un precio el cron responde 502 para que el workflow falle', async () => {
    await seedAssets([
      { ticker: 'BTC', type: 'CRYPTO', currentPrice: 60000 },
      { ticker: 'EURUSD', type: 'FIAT', currentPrice: 1.1 },
    ]);
    const { user } = await createTestUser();
    await buy(user.id, 'BTC', 1);
    fetchMock = installFetchMock([
      { match: /simple\/price/, status: 500, response: {} },
      { match: /quote\?symbol=EUR%2FUSD/, status: 401, response: { status: 'error', message: 'apikey inválida' } },
    ]);

    const { status, json } = await call(refreshAssets, '/api/cronjobs/refresh-assets', { method: 'POST', headers: cronHeaders });

    expect(status).toBe(502);
    expect(json.success).toBe(false);
    expect(json.updated).toBe(0);
    expect(json.failed).toBe(2);
    expect(Number((await query('SELECT current_price FROM assets WHERE ticker = ?', ['BTC']))[0].current_price)).toBe(60000);
  });
});

describe('estadísticas e informes', () => {
  test('cada punto de la progresión lleva el P&L realizado acumulado hasta su fecha', async () => {
    await seedAssets([{ ticker: 'AAPL', currentPrice: 110 }]);
    const { user, authHeaders } = await createTestUser();
    await buy(user.id, 'AAPL', 10, 100, '2026-01-01');
    await sell(user.id, 'AAPL', 4, 150, '2026-01-10'); // +200 realizados
    await sell(user.id, 'AAPL', 1, 90, '2026-01-20'); // −10 realizados
    await db.insert(portfolioSnapshots).values([
      { userId: user.id, date: new Date('2026-01-05T12:00:00Z'), totalInvested: 1000, totalValue: 1100 },
      { userId: user.id, date: new Date('2026-01-15T12:00:00Z'), totalInvested: 600, totalValue: 660 },
      { userId: user.id, date: new Date('2026-01-25T12:00:00Z'), totalInvested: 500, totalValue: 550 },
    ]);

    const { json } = await call(dashboardStats, '/api/dashboard/stats?onlyProgression=1', { headers: authHeaders });

    expect(json.progression.map((point) => point.realizedGain)).toEqual([0, 200, 190]);
    // Rendimiento total entre el primer y el último punto: latente + realizado
    const total = (point) => point.value - point.invested + point.realizedGain;
    expect(total(json.progression[2]) - total(json.progression[0])).toBe(140);
  });

  test('posición sin precio: se valora a coste y se marca con hasPrice=false', async () => {
    await seedAssets([
      { ticker: 'AAPL', currentPrice: 110 },
      { ticker: 'NUEVA', currentPrice: 0 },
    ]);
    const { user, authHeaders } = await createTestUser();
    await buy(user.id, 'AAPL', 10, 100);
    await buy(user.id, 'NUEVA', 1000, 1);

    const { json } = await call(dashboardStats, '/api/dashboard/stats', { headers: authHeaders });

    const unpriced = json.stockDistribution.find((item) => item.ticker === 'NUEVA');
    expect(unpriced).toMatchObject({ hasPrice: false, currentValue: 1000, gainLoss: 0, gainLossPercent: 0 });
    expect(json.stockDistribution.find((item) => item.ticker === 'AAPL').hasPrice).toBe(true);
    expect(json.stats.portfolioTotal.usd).toBe(2100);
    expect(json.stats.roi).toBeCloseTo(5, 9); // +100 sobre 2000, no −45 %
  });

  test('los informes se sirven en un sandbox sin acceso al origen de la app', () => {
    expect(REPORT_CSP).toMatch(/^sandbox /);
    expect(REPORT_CSP).toContain('allow-scripts');
    expect(REPORT_CSP).not.toContain('allow-same-origin');
    expect(REPORT_CSP).toContain("connect-src 'none'");
  });
});
