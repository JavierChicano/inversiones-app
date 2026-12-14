import { beforeEach, describe, expect, test } from 'bun:test';
import { GET as systemStatus } from '@/app/api/system/status/route';
import { recordPriceFeedOutcome } from '@/lib/services/priceFeedStatus.service';
import { createTestUser, resetDatabase } from '../helpers/db.js';
import { call } from '../helpers/http.js';

beforeEach(resetDatabase);

const minutesAgo = (minutes) => new Date(Math.floor(Date.now() / 1000) * 1000 - minutes * 60_000);

describe('GET /api/system/status', () => {
  test('exige sesión', async () => {
    expect((await call(systemStatus, '/api/system/status')).status).toBe(401);
  });

  test('sin nada anotado, o con el proveedor funcionando, no hay aviso', async () => {
    const { authHeaders } = await createTestUser();

    const empty = await call(systemStatus, '/api/system/status', { headers: authHeaders });
    expect(empty.status).toBe(200);
    expect(empty.json.priceFeed).toEqual({
      usingFallback: false,
      provider: 'Alpaca',
      since: null,
      reason: null,
      consecutiveFailures: 0,
      lastSuccessAt: null,
    });

    const ok = minutesAgo(1);
    await recordPriceFeedOutcome({ ok: true, now: ok });
    const healthy = await call(systemStatus, '/api/system/status', { headers: authHeaders });
    expect(healthy.json.priceFeed.usingFallback).toBe(false);
    expect(healthy.json.priceFeed.lastSuccessAt).toBe(ok.toISOString());
  });

  test('un fallo suelto o reciente no avisa; tres seguidos durante 10 minutos, sí', async () => {
    const { authHeaders } = await createTestUser();
    const status = async () => (await call(systemStatus, '/api/system/status', { headers: authHeaders })).json.priceFeed;

    await recordPriceFeedOutcome({ ok: false, reason: 'acciones: HTTP 503', now: minutesAgo(11) });
    expect((await status()).usingFallback).toBe(false);

    await recordPriceFeedOutcome({ ok: false, reason: 'acciones: HTTP 503', now: minutesAgo(6) });
    expect(await status()).toMatchObject({ usingFallback: false, consecutiveFailures: 2, reason: null });

    await recordPriceFeedOutcome({ ok: false, reason: 'acciones: sin respuesta en 10 s', now: minutesAgo(1) });
    expect(await status()).toEqual({
      usingFallback: true,
      provider: 'Alpaca',
      since: minutesAgo(11).toISOString(),
      reason: 'acciones: sin respuesta en 10 s',
      consecutiveFailures: 3,
      lastSuccessAt: null,
    });

    await recordPriceFeedOutcome({ ok: true });
    expect(await status()).toMatchObject({ usingFallback: false, consecutiveFailures: 0, since: null, reason: null });
  });

  test('tres fallos en menos de 10 minutos (pulsaciones seguidas del botón) no avisan', async () => {
    const { authHeaders } = await createTestUser();

    for (const minutes of [2, 1, 0]) {
      await recordPriceFeedOutcome({ ok: false, reason: 'acciones: HTTP 500', now: minutesAgo(minutes) });
    }

    const { json } = await call(systemStatus, '/api/system/status', { headers: authHeaders });
    expect(json.priceFeed).toMatchObject({ usingFallback: false, consecutiveFailures: 3 });
  });
});
