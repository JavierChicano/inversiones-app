import { beforeEach, describe, expect, test } from 'bun:test';
import { PATCH as savePreferences } from '@/app/api/profile/preferences/route';
import { GET as verifyGet } from '@/app/api/auth/verify/route';
import { POST as login } from '@/app/api/auth/login/route';
import { MARKET_IDS } from '@/lib/utils/marketSessions';
import { createTestUser, query, resetDatabase } from '../helpers/db.js';
import { call } from '../helpers/http.js';

beforeEach(resetDatabase);

const save = (authHeaders, body) =>
  call(savePreferences, '/api/profile/preferences', { method: 'PATCH', headers: authHeaders, body });

describe('PATCH /api/profile/preferences', () => {
  test('exige sesión', async () => {
    const { status } = await call(savePreferences, '/api/profile/preferences', {
      method: 'PATCH',
      body: { navbarMarkets: [] },
    });

    expect(status).toBe(401);
  });

  test('guarda la selección ordenada como el catálogo y sin repetidos', async () => {
    const { user, authHeaders } = await createTestUser();

    const { status, json } = await save(authHeaders, { navbarMarkets: ['newyork', 'madrid', 'newyork'] });

    expect(status).toBe(200);
    expect(json.user).toMatchObject({ id: user.id, email: user.email, navbarMarkets: ['madrid', 'newyork'] });
    expect(json.user.password).toBeUndefined();

    const rows = await query('SELECT navbar_markets FROM users WHERE id = ?', [user.id]);
    expect(rows[0].navbar_markets).toBe('["madrid","newyork"]');
  });

  test('una lista vacía significa ninguno y null vuelve a todos', async () => {
    const { user, authHeaders } = await createTestUser();

    const none = await save(authHeaders, { navbarMarkets: [] });
    expect(none.json.user.navbarMarkets).toEqual([]);

    const all = await save(authHeaders, { navbarMarkets: null });
    expect(all.json.user.navbarMarkets).toBeNull();

    const rows = await query('SELECT navbar_markets FROM users WHERE id = ?', [user.id]);
    expect(rows[0].navbar_markets).toBeNull();
  });

  test('rechaza mercados desconocidos y cuerpos sin preferencias', async () => {
    const { user, authHeaders } = await createTestUser();

    const unknown = await save(authHeaders, { navbarMarkets: ['madrid', 'marte'] });
    expect(unknown.status).toBe(400);
    expect(unknown.json.error).toBe('Mercado desconocido: marte');

    expect((await save(authHeaders, { navbarMarkets: 'madrid' })).status).toBe(400);
    expect((await save(authHeaders, { navbarMarkets: [null] })).status).toBe(400);
    expect((await save(authHeaders, {})).status).toBe(400);
    expect((await save(authHeaders, '{no es json')).status).toBe(400);

    const rows = await query('SELECT navbar_markets FROM users WHERE id = ?', [user.id]);
    expect(rows[0].navbar_markets).toBeNull();
  });

  test('guarda la moneda principal sin tocar los mercados (y al revés)', async () => {
    const { user, authHeaders } = await createTestUser();
    await save(authHeaders, { navbarMarkets: ['madrid'] });

    const usd = await save(authHeaders, { currencyPreference: 'USD' });
    expect(usd.status).toBe(200);
    expect(usd.json.user).toMatchObject({ currencyPreference: 'USD', navbarMarkets: ['madrid'] });

    const markets = await save(authHeaders, { navbarMarkets: ['crypto'] });
    expect(markets.json.user).toMatchObject({ currencyPreference: 'USD', navbarMarkets: ['crypto'] });

    const both = await save(authHeaders, { currencyPreference: 'EUR', navbarMarkets: null });
    expect(both.json.user).toMatchObject({ currencyPreference: 'EUR', navbarMarkets: null });

    const rows = await query('SELECT currency_preference, navbar_markets FROM users WHERE id = ?', [user.id]);
    expect(rows[0]).toMatchObject({ currency_preference: 'EUR', navbar_markets: null });
  });

  test('rechaza monedas que no son EUR ni USD', async () => {
    const { user, authHeaders } = await createTestUser();

    for (const currencyPreference of ['GBP', 'eur', null, 1]) {
      const { status, json } = await save(authHeaders, { currencyPreference });
      expect(status).toBe(400);
      expect(json.error).toBe('La moneda principal debe ser EUR o USD');
    }

    const rows = await query('SELECT currency_preference FROM users WHERE id = ?', [user.id]);
    expect(rows[0].currency_preference).toBe('EUR');
  });

  test('solo cambia las preferencias del propio usuario', async () => {
    const first = await createTestUser();
    const second = await createTestUser();

    await save(first.authHeaders, { navbarMarkets: ['crypto'] });

    const rows = await query('SELECT navbar_markets FROM users WHERE id = ?', [second.user.id]);
    expect(rows[0].navbar_markets).toBeNull();
  });
});

describe('preferencias en la sesión', () => {
  test('un usuario nuevo ve todos los mercados (null)', async () => {
    const { authHeaders } = await createTestUser();

    const { json } = await call(verifyGet, '/api/auth/verify', { headers: authHeaders });
    expect(json.user.navbarMarkets).toBeNull();
  });

  test('verify y login devuelven la selección guardada', async () => {
    const { authHeaders } = await createTestUser({ email: 'mercados@test.com', password: 'secret123' });
    await save(authHeaders, { navbarMarkets: ['tokyo', 'crypto'] });

    const verified = await call(verifyGet, '/api/auth/verify', { headers: authHeaders });
    expect(verified.json.user.navbarMarkets).toEqual(['tokyo', 'crypto']);

    const logged = await call(login, '/api/auth/login', {
      method: 'POST',
      body: { email: 'mercados@test.com', password: 'secret123' },
    });
    expect(logged.json.user.navbarMarkets).toEqual(['tokyo', 'crypto']);
  });

  test('la moneda principal es EUR salvo que se haya elegido USD', async () => {
    const { user, authHeaders } = await createTestUser();
    const currencyOf = async () => (await call(verifyGet, '/api/auth/verify', { headers: authHeaders })).json.user.currencyPreference;

    expect(await currencyOf()).toBe('EUR');

    await query('UPDATE users SET currency_preference = NULL WHERE id = ?', [user.id]);
    expect(await currencyOf()).toBe('EUR');

    await query("UPDATE users SET currency_preference = 'USD' WHERE id = ?", [user.id]);
    expect(await currencyOf()).toBe('USD');
  });

  test('un valor guardado ilegible o con ids retirados no rompe la sesión', async () => {
    const { user, authHeaders } = await createTestUser();

    await query('UPDATE users SET navbar_markets = ? WHERE id = ?', ['no es json', user.id]);
    expect((await call(verifyGet, '/api/auth/verify', { headers: authHeaders })).json.user.navbarMarkets).toBeNull();

    await query('UPDATE users SET navbar_markets = ? WHERE id = ?', ['["europe","madrid"]', user.id]);
    expect((await call(verifyGet, '/api/auth/verify', { headers: authHeaders })).json.user.navbarMarkets).toEqual([
      'madrid',
    ]);
  });

  test('guardar todos los ids uno a uno es una selección explícita', async () => {
    const { authHeaders } = await createTestUser();

    const { json } = await save(authHeaders, { navbarMarkets: [...MARKET_IDS].reverse() });
    expect(json.user.navbarMarkets).toEqual(MARKET_IDS);
  });
});
