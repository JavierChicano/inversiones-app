/** Recarga de datos al volver a la pestaña (lib/refreshOnReturn.js) */
import { describe, expect, test } from 'bun:test';
import { RETRY_DELAYS_MS, STALE_AFTER_MS, createReturnRefresher } from '@/lib/refreshOnReturn';

function setup() {
  const state = { time: 0, visible: true, online: true, refreshes: 0, probes: 0, timers: [] };
  const refresher = createReturnRefresher({
    isVisible: () => state.visible,
    probe: async () => {
      state.probes += 1;
      if (!state.online) throw new TypeError('Failed to fetch');
      return true;
    },
    refresh: () => { state.refreshes += 1; },
    now: () => state.time,
    setTimer: (callback, ms) => state.timers.push({ callback, ms }),
    clearTimer: () => { state.timers.length = 0; },
  });
  return { state, refresher };
}

describe('createReturnRefresher', () => {
  test('no recarga si los datos son recientes', async () => {
    const { state, refresher } = setup();
    state.time = STALE_AFTER_MS - 1;
    await refresher.onReturn();
    expect(state).toMatchObject({ refreshes: 0, probes: 0 });
  });

  test('recarga una vez al volver con datos viejos, aunque lleguen varios avisos juntos', async () => {
    const { state, refresher } = setup();
    state.time = STALE_AFTER_MS;
    await Promise.all([refresher.onReturn(), refresher.onReturn()]);
    await refresher.onReturn();
    expect(state).toMatchObject({ refreshes: 1, probes: 1 });
  });

  test('en segundo plano no hace nada ni deja temporizadores', async () => {
    const { state, refresher } = setup();
    state.time = STALE_AFTER_MS * 100;
    state.visible = false;
    await refresher.onReturn();
    expect(state).toMatchObject({ refreshes: 0, probes: 0 });
    expect(state.timers).toHaveLength(0);
  });

  test('sin conexión reintenta un número limitado de veces y recarga cuando vuelve', async () => {
    const { state, refresher } = setup();
    state.time = STALE_AFTER_MS;
    state.online = false;
    await refresher.onReturn();
    expect(state.timers.map((timer) => timer.ms)).toEqual([RETRY_DELAYS_MS[0]]);

    state.online = true;
    await state.timers[0].callback();
    expect(state.refreshes).toBe(1);

    state.time += STALE_AFTER_MS;
    state.online = false;
    await refresher.onReturn();
    for (let i = 0; i < 10 && state.timers.length > 0; i += 1) await state.timers[0].callback();
    expect(state.refreshes).toBe(1);
    expect(state.probes).toBe(2 + 1 + RETRY_DELAYS_MS.length);
  });

  test('una recarga manual cuenta como datos recientes', async () => {
    const { state, refresher } = setup();
    state.time = STALE_AFTER_MS;
    refresher.markFresh();
    await refresher.onReturn();
    expect(state.refreshes).toBe(0);
  });

  test('tras desmontar no recarga', async () => {
    const { state, refresher } = setup();
    state.time = STALE_AFTER_MS;
    refresher.stop();
    await refresher.onReturn();
    expect(state.refreshes).toBe(0);
  });
});
