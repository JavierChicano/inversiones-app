import { describe, expect, test } from 'bun:test';
import { CRON_INTERVAL_MINUTES, TASKS, runTasks, tasksFor } from '../../cloudflare/cron-worker/src/schedule.js';
import worker from '../../cloudflare/cron-worker/src/index.js';

const at = (iso) => new Date(iso).getTime();
const names = (tasks) => tasks.map((task) => task.name);
const ENV = { VERCEL_URL: 'https://app.example.com', CRON_SECRET: 'secreto' };

/** `fetch` simulado: responde lo que diga `respond` y apunta cada llamada */
function fakeFetch(respond) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url: String(url), init });
    return respond(String(url), calls.length);
  };
  return { impl, calls };
}

const ok = () => new Response('{"success":true}', { status: 200 });

describe('tasksFor', () => {
  test('fuera de la ejecución de en punto solo refresca precios', () => {
    expect(names(tasksFor(at('2026-12-10T14:05:00Z')))).toEqual(['refresh-assets']);
    expect(names(tasksFor(at('2026-12-10T14:20:00Z')))).toEqual(['refresh-assets']);
    expect(names(tasksFor(at('2026-12-10T14:55:00Z')))).toEqual(['refresh-assets']);
  });

  test('a en punto refresca precios y después guarda el snapshot', () => {
    expect(names(tasksFor(at('2026-12-10T14:00:00Z')))).toEqual(['refresh-assets', 'snapshot']);
  });

  test('el día 1 a las 03:00 UTC añade el backup, al final', () => {
    expect(names(tasksFor(at('2027-01-01T03:00:00Z')))).toEqual(['refresh-assets', 'snapshot', 'backup-db']);
  });

  test('el backup no se repite en el resto de ejecuciones del día 1', () => {
    expect(names(tasksFor(at('2027-01-01T03:20:00Z')))).toEqual(['refresh-assets']);
    expect(names(tasksFor(at('2027-01-01T04:00:00Z')))).toEqual(['refresh-assets', 'snapshot']);
    expect(names(tasksFor(at('2027-01-02T03:00:00Z')))).toEqual(['refresh-assets', 'snapshot']);
  });

  test('una ejecución que llega con retraso sigue contando para su tramo', () => {
    expect(names(tasksFor(at('2026-12-10T14:03:27Z')))).toEqual(['refresh-assets', 'snapshot']);
    expect(names(tasksFor(at('2026-12-10T14:08:27Z')))).toEqual(['refresh-assets']);
  });

  test('en un día salen 288 refrescos y 24 snapshots; en un mes, un backup', () => {
    const counts = { 'refresh-assets': 0, snapshot: 0, 'backup-db': 0 };
    const start = at('2027-03-01T00:00:00Z');
    const runsPerDay = (24 * 60) / CRON_INTERVAL_MINUTES;

    for (let i = 0; i < runsPerDay * 31; i += 1) {
      for (const name of names(tasksFor(start + i * CRON_INTERVAL_MINUTES * 60_000))) counts[name] += 1;
    }

    expect(counts).toEqual({ 'refresh-assets': 288 * 31, snapshot: 24 * 31, 'backup-db': 1 });
  });
});

describe('runTasks', () => {
  test('llama por POST a cada endpoint con el secreto, en orden', async () => {
    const { impl, calls } = fakeFetch(ok);

    const results = await runTasks([TASKS.refreshAssets, TASKS.snapshot], ENV, { fetch: impl });

    expect(calls.map((call) => call.url)).toEqual([
      'https://app.example.com/api/cronjobs/refresh-assets',
      'https://app.example.com/api/cronjobs/snapshot',
    ]);
    for (const call of calls) {
      expect(call.init.method).toBe('POST');
      expect(call.init.headers.Authorization).toBe('Bearer secreto');
      expect(call.init.redirect).toBe('manual');
    }
    expect(results.map((result) => [result.name, result.ok, result.status])).toEqual([
      ['refresh-assets', true, 200],
      ['snapshot', true, 200],
    ]);
  });

  test('admite VERCEL_URL con barra final', async () => {
    const { impl, calls } = fakeFetch(ok);
    await runTasks([TASKS.snapshot], { ...ENV, VERCEL_URL: 'https://app.example.com/' }, { fetch: impl });
    expect(calls[0].url).toBe('https://app.example.com/api/cronjobs/snapshot');
  });

  test('un fallo en una tarea no impide la siguiente', async () => {
    const { impl, calls } = fakeFetch((url) =>
      url.endsWith('refresh-assets') ? new Response('{"error":"sin precios"}', { status: 502 }) : ok()
    );

    const results = await runTasks([TASKS.refreshAssets, TASKS.snapshot], ENV, { fetch: impl, wait: async () => {} });

    expect(calls).toHaveLength(2);
    expect(results[0]).toMatchObject({ name: 'refresh-assets', ok: false, attempts: 1 });
    expect(results[0].error).toContain('HTTP 502');
    expect(results[1]).toMatchObject({ name: 'snapshot', ok: true });
  });

  test('el snapshot se reintenta una vez ante un error 5xx', async () => {
    const waits = [];
    const { impl, calls } = fakeFetch((url, n) => (n === 1 ? new Response('caído', { status: 503 }) : ok()));

    const results = await runTasks([TASKS.snapshot], ENV, { fetch: impl, wait: async (ms) => waits.push(ms) });

    expect(calls).toHaveLength(2);
    expect(waits).toHaveLength(1);
    expect(results[0]).toMatchObject({ ok: true, attempts: 2 });
  });

  test('tras agotar los reintentos la tarea queda como fallida', async () => {
    const { impl, calls } = fakeFetch(() => new Response('caído', { status: 500 }));

    const results = await runTasks([TASKS.backup], ENV, { fetch: impl, wait: async () => {} });

    expect(calls).toHaveLength(2);
    expect(results[0]).toMatchObject({ ok: false, attempts: 2 });
  });

  test('un error de red también se reintenta', async () => {
    let n = 0;
    const impl = async () => {
      n += 1;
      if (n === 1) throw new TypeError('fetch failed');
      return ok();
    };

    const results = await runTasks([TASKS.snapshot], ENV, { fetch: impl, wait: async () => {} });

    expect(results[0]).toMatchObject({ ok: true, attempts: 2 });
  });

  test('un 401 no se reintenta: es de configuración', async () => {
    const { impl, calls } = fakeFetch(() => new Response('{"error":"No autorizado"}', { status: 401 }));

    const results = await runTasks([TASKS.snapshot], ENV, { fetch: impl, wait: async () => {} });

    expect(calls).toHaveLength(1);
    expect(results[0].ok).toBe(false);
    expect(results[0].error).toContain('HTTP 401');
  });

  test('un redirect se trata como error y dice a dónde apunta', async () => {
    const { impl, calls } = fakeFetch(
      () => new Response(null, { status: 308, headers: { location: 'https://www.example.com/api/cronjobs/snapshot' } })
    );

    const results = await runTasks([TASKS.snapshot], ENV, { fetch: impl, wait: async () => {} });

    expect(calls).toHaveLength(1);
    expect(results[0].ok).toBe(false);
    expect(results[0].error).toContain('https://www.example.com/api/cronjobs/snapshot');
  });

  test('sin secretos falla antes de llamar a nada', async () => {
    const { impl, calls } = fakeFetch(ok);

    await expect(runTasks([TASKS.snapshot], { VERCEL_URL: '', CRON_SECRET: 'x' }, { fetch: impl })).rejects.toThrow('VERCEL_URL');
    await expect(runTasks([TASKS.snapshot], { VERCEL_URL: 'https://a.b' }, { fetch: impl })).rejects.toThrow('CRON_SECRET');
    expect(calls).toHaveLength(0);
  });

  test('los mensajes del registro no incluyen el secreto', async () => {
    const lines = [];
    const { impl } = fakeFetch(() => new Response('caído', { status: 500 }));

    await runTasks([TASKS.snapshot], ENV, { fetch: impl, wait: async () => {}, log: (line) => lines.push(line) });

    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain('secreto');
  });
});

describe('worker.scheduled', () => {
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;

  async function runScheduled(respond, scheduledTime) {
    const { impl, calls } = fakeFetch(respond);
    const pending = [];
    globalThis.fetch = impl;
    console.log = () => {};
    try {
      const run = worker.scheduled({ cron: '*/5 * * * *', scheduledTime }, ENV, {
        waitUntil: (promise) => pending.push(promise.catch(() => 'rechazada')),
      });
      return { calls, pending, error: await run.then(() => null, (error) => error) };
    } finally {
      globalThis.fetch = originalFetch;
      console.log = originalLog;
    }
  }

  test('lanza las tareas de su hora y termina bien', async () => {
    const { calls, error, pending } = await runScheduled(ok, at('2026-12-10T14:00:00Z'));

    expect(error).toBeNull();
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
      '/api/cronjobs/refresh-assets',
      '/api/cronjobs/snapshot',
    ]);
    expect(pending).toHaveLength(1);
  });

  test('si una tarea falla, la ejecución termina con error (y así lo ve Cloudflare)', async () => {
    const { error, pending } = await runScheduled(
      () => new Response('{"error":"No autorizado"}', { status: 401 }),
      at('2026-12-10T14:20:00Z')
    );

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('refresh-assets');
    expect(await pending[0]).toBe('rechazada');
  });
});
