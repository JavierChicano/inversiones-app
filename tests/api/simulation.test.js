import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { GET as getSimulation } from '@/app/api/simulation/route';
import { POST as importEntry } from '@/app/api/simulation/entries/route';
import { DELETE as deleteEntry } from '@/app/api/simulation/entries/[id]/route';
import { getSimulationState, importModelResponse, removeModelResponse, resetSimulationCaches } from '@/lib/services/simulation.service';
import { createSnapshots } from '@/lib/repository/portfolio.repository';
import { createTestUser, query, resetDatabase } from '../helpers/db.js';
import { installFetchMock } from '../helpers/fetchMock.js';
import { call } from '../helpers/http.js';

const OWNER_EMAIL = 'owner@test.com';
const at = (iso) => Date.parse(iso);

const SATURDAY = at('2026-12-26T12:00:00Z'); // ventana abierta para la semana del 28
const TUESDAY = at('2026-12-29T18:00:00Z'); // semana en curso
const AFTER_CLOSE = at('2026-12-31T21:30:00Z'); // media hora después del cierre del jueves (viernes festivo)

const answer = (apuestas, modelo = 'Modelo de prueba 1.0', esfuerzo = 'alto') => `\`\`\`json\n${JSON.stringify({ modelo, esfuerzo, apuestas })}\n\`\`\``;
const bet = (ticker, direccion, peso, extra = {}) => ({ ticker, direccion, peso, conviccion: 6, objetivo: null, stop: null, tesis: `Tesis de ${ticker}`, ...extra });

const NVDA_AND_TSLA = answer([bet('NVDA', 'LARGO', 60, { objetivo: 195, stop: 176 }), bet('TSLA', 'CORTO', 40)]);

/** Alpaca conoce estos símbolos; cualquier otro simplemente no viene en la respuesta */
const KNOWN = { NVDA: 180, TSLA: 400, SPY: 700, AAPL: 270 };
const snapshots = (url) => {
  const symbols = new URL(url).searchParams.get('symbols').split(',');
  return Object.fromEntries(symbols.filter((symbol) => KNOWN[symbol]).map((symbol) => [symbol, { dailyBar: { c: KNOWN[symbol] } }]));
};

/** Catálogo de ETF de Twelve Data: lo que no está ahí y cotiza es una acción */
const ETFS = new Set(['SPY']);
const etfCatalog = (url) => {
  const symbol = new URL(url).searchParams.get('symbol');
  return { data: ETFS.has(symbol) ? [{ symbol, name: `${symbol} ETF` }] : [], status: 'ok' };
};
const typeCalls = () => fetchMock.calls.filter((item) => item.url.includes('api.twelvedata.com/etfs'));

const bar = (date, o, h, l, c) => ({ t: `${date}T05:00:00Z`, o, h, l, c });
const WEEK_BARS = {
  NVDA: [bar('2026-12-28', 180, 186, 179, 185), bar('2026-12-29', 185, 199, 184, 198), bar('2026-12-30', 198, 200, 190, 192), bar('2026-12-31', 192, 196, 191, 195)],
  TSLA: [bar('2026-12-28', 400, 405, 380, 384), bar('2026-12-29', 384, 390, 370, 372), bar('2026-12-30', 372, 381, 368, 380), bar('2026-12-31', 380, 383, 375, 376)],
  // El lunes AAPL toca 259 y 281: con un stop en 260 y un objetivo en 280, el orden lo decide todo
  AAPL: [bar('2026-12-28', 270, 281, 259, 262), bar('2026-12-29', 262, 265, 261, 264), bar('2026-12-30', 264, 266, 262, 265), bar('2026-12-31', 265, 268, 264, 267)],
  SPY: [bar('2026-12-28', 700, 706, 699, 705), bar('2026-12-29', 705, 708, 701, 702), bar('2026-12-30', 702, 710, 700, 709), bar('2026-12-31', 709, 715, 707, 714)],
};
/** Barras de la semana hasta una fecha (lo que Alpaca tendría ese día) */
const barsUntil = (lastDate) => (url) => {
  const symbols = new URL(url).searchParams.get('symbols').split(',');
  return {
    bars: Object.fromEntries(symbols.filter((symbol) => WEEK_BARS[symbol]).map((symbol) => [symbol, WEEK_BARS[symbol].filter((item) => item.t.slice(0, 10) <= lastDate)])),
    next_page_token: null,
  };
};

/** Dividendos de la semana que Alpaca conoce: [símbolo, fecha en que ya cotiza sin él, importe por acción] */
const dividendsOf = (list) => (url) => {
  const symbols = new URL(url).searchParams.get('symbols').split(',');
  const found = list.filter(([symbol]) => symbols.includes(symbol)).map(([symbol, ex_date, rate]) => ({ symbol, ex_date, rate, special: false }));
  return { corporate_actions: found.length > 0 ? { cash_dividends: found } : {}, next_page_token: null };
};

let fetchMock;
const mockAlpaca = (lastBarDate = '2026-12-31', { dividends = [], dividendsFail = false } = {}) => {
  fetchMock?.restore();
  fetchMock = installFetchMock([
    { match: /\/v2\/stocks\/snapshots/, response: snapshots },
    { match: /\/v2\/stocks\/bars/, response: barsUntil(lastBarDate) },
    dividendsFail ? { match: /\/v1\/corporate-actions/, status: 500, response: {} } : { match: /\/v1\/corporate-actions/, response: dividendsOf(dividends) },
    { match: /api\.twelvedata\.com\/etfs/, response: etfCatalog },
  ]);
  return fetchMock;
};
const barCalls = () => fetchMock.calls.filter((item) => item.url.includes('/v2/stocks/bars'));
const dividendCalls = () => fetchMock.calls.filter((item) => item.url.includes('/v1/corporate-actions'));

beforeEach(async () => {
  await resetDatabase();
  resetSimulationCaches();
  process.env.ALPACA_API_KEY = 'test-alpaca-key';
  process.env.ALPACA_API_SECRET = 'test-alpaca-secret';
});
afterEach(() => {
  fetchMock?.restore();
  fetchMock = null;
  setSystemTime();
  process.env.ALPACA_API_KEY = '';
  process.env.ALPACA_API_SECRET = '';
});

describe('acceso a /api/simulation', () => {
  test('sin sesión responde 401 y con otra cuenta 404, en las tres rutas', async () => {
    const other = await createTestUser({ email: 'otra@test.com' });
    const post = { method: 'POST', body: { model: 'claude', response: NVDA_AND_TSLA } };

    expect((await call(getSimulation, '/api/simulation')).status).toBe(401);
    expect((await call(importEntry, '/api/simulation/entries', post)).status).toBe(401);
    expect((await call(deleteEntry, '/api/simulation/entries/1', { method: 'DELETE' }, { id: '1' })).status).toBe(401);

    expect((await call(getSimulation, '/api/simulation', { headers: other.authHeaders })).status).toBe(404);
    expect((await call(importEntry, '/api/simulation/entries', { ...post, headers: other.authHeaders })).status).toBe(404);
    expect((await call(deleteEntry, '/api/simulation/entries/1', { method: 'DELETE', headers: other.authHeaders }, { id: '1' })).status).toBe(404);

    expect(await query('SELECT * FROM simulation_rounds')).toHaveLength(0);
  });

  test('el dueño importa, consulta y quita una respuesta por las rutas', async () => {
    setSystemTime(new Date(SATURDAY));
    const owner = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();

    const created = await call(importEntry, '/api/simulation/entries', { method: 'POST', headers: owner.authHeaders, body: { model: 'claude', response: NVDA_AND_TSLA } });
    expect(created.status).toBe(201);

    const state = await call(getSimulation, '/api/simulation', { headers: owner.authHeaders });
    expect(state.status).toBe(200);
    expect(state.json.phase).toMatchObject({ type: 'open', weekStart: '2026-12-28', lastSession: '2026-12-31', sessions: 4 });
    expect(state.json.rounds).toHaveLength(1);
    expect(state.json.rounds[0].entries[0]).toMatchObject({ id: created.json.entryId, model: 'claude', modelVersion: 'Modelo de prueba 1.0', modelEffort: 'alto' });
    expect(state.json.ownerInfo).toMatchObject({ key: 'owner', name: 'Tú' });
    expect(state.json.curve).toHaveLength(1);
    expect(Object.keys(state.json.prompts)).toEqual(['chatgpt', 'claude', 'gemini', 'grok']);

    const invalid = await call(importEntry, '/api/simulation/entries', { method: 'POST', headers: owner.authHeaders, body: { model: 'grok', response: 'no sé' } });
    expect(invalid.status).toBe(400);
    expect(invalid.json.errors[0]).toContain('No encuentro un JSON válido');

    expect((await call(deleteEntry, '/api/simulation/entries/abc', { method: 'DELETE', headers: owner.authHeaders }, { id: 'abc' })).status).toBe(400);
    const removed = await call(deleteEntry, `/api/simulation/entries/${created.json.entryId}`, { method: 'DELETE', headers: owner.authHeaders }, { id: String(created.json.entryId) });
    expect(removed.status).toBe(200);
    expect(await query('SELECT * FROM simulation_rounds')).toHaveLength(0);
  });
});

describe('importar la respuesta de un modelo', () => {
  test('crea la ronda de la semana abierta y guarda apuestas, respuesta y prompt', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();

    const result = await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY });
    expect(result.ok).toBe(true);

    const [round] = await query('SELECT * FROM simulation_rounds');
    expect(round).toMatchObject({ user_id: user.id, week_start: '2026-12-28', commission_rate: 0.0025, settled_at: null, prices_updated_at: null });

    const [entry] = await query('SELECT * FROM simulation_entries');
    expect(entry).toMatchObject({ round_id: round.id, model: 'claude', model_version: 'Modelo de prueba 1.0', model_effort: 'alto', chosen_model: null, notes: null, prompt_version: 'v5', response: NVDA_AND_TSLA });
    expect(Number(entry.imported_at)).toBe(SATURDAY / 1000);
    expect(JSON.parse(entry.bets)).toEqual([
      { ticker: 'NVDA', direction: 'LONG', weight: 60, conviction: 6, entryLimit: null, target: 195, stop: 176, thesis: 'Tesis de NVDA', assetType: 'STOCK' },
      { ticker: 'TSLA', direction: 'SHORT', weight: 40, conviction: 6, entryLimit: null, target: null, stop: null, thesis: 'Tesis de TSLA', assetType: 'STOCK' },
    ]);
    expect(entry.prompt).toContain('apertura de Wall Street del lunes, 28 de diciembre de 2026');
    expect(entry.prompt).toContain('Es tu primera semana');

    // Antes de la apertura no se pide ningún precio
    const state = await getSimulationState(user.id, { now: SATURDAY });
    expect(barCalls()).toHaveLength(0);
    expect(state.rounds[0]).toMatchObject({ status: 'open', number: 1, benchmark: null });
    // Sí el último precio de cada activo apostado, como referencia para leer sus órdenes
    expect(state.referencePrices).toEqual({ NVDA: 180, TSLA: 400 });
    const snapshotCalls = () => fetchMock.calls.filter((item) => item.url.includes('/v2/stocks/snapshots')).length;
    const asked = snapshotCalls();
    await getSimulationState(user.id, { now: SATURDAY + 4 * 60_000 });
    expect(snapshotCalls()).toBe(asked);
    await getSimulationState(user.id, { now: SATURDAY + 6 * 60_000 });
    expect(snapshotCalls()).toBe(asked + 2);

    // Con la semana en curso ya hay precios de verdad: la referencia sobra
    mockAlpaca('2026-12-29');
    expect((await getSimulationState(user.id, { now: TUESDAY })).referencePrices).toEqual({});
    expect(state.pendingSettlement).toBe(false);
    expect(state.priceWarning).toBeNull();
  });

  test('un segundo modelo entra en la misma ronda; el mismo modelo dos veces, no', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();

    await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY });
    const second = await importModelResponse(user.id, { model: 'grok', response: answer([bet('AAPL', 'LARGO', 100)]) }, { now: SATURDAY });
    expect(second.ok).toBe(true);
    // El esfuerzo es opcional: un modelo que no lo tiene responde null
    const noEffort = await importModelResponse(user.id, { model: 'gemini', response: answer([bet('AAPL', 'LARGO', 100)], 'Otro modelo', null) }, { now: SATURDAY });
    expect(noEffort.ok).toBe(true);
    expect((await query("SELECT model_effort FROM simulation_entries WHERE model = 'gemini'"))[0].model_effort).toBeNull();

    const repeated = await importModelResponse(user.id, { model: 'claude', response: answer([bet('AAPL', 'LARGO', 100)]) }, { now: SATURDAY });
    expect(repeated).toMatchObject({ ok: false, status: 409 });
    expect(repeated.error).toContain('Claude ya tiene respuesta esta semana');

    expect(await query('SELECT * FROM simulation_rounds')).toHaveLength(1);
    expect((await query('SELECT model FROM simulation_entries ORDER BY id')).map((row) => row.model)).toEqual(['claude', 'grok', 'gemini']);
  });

  test('guarda las notas del modelo y el modelo que se eligió, y la semana siguiente se las devuelve', async () => {
    setSystemTime(new Date(SATURDAY));
    const owner = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    const withNotes = `\`\`\`json\n${JSON.stringify({ modelo: 'Modelo 2', esfuerzo: null, notas: 'Mis stops saltan por ruido: los pongo más lejos.', apuestas: [bet('NVDA', 'LARGO', 100)] })}\n\`\`\``;

    const created = await call(importEntry, '/api/simulation/entries', { method: 'POST', headers: owner.authHeaders, body: { model: 'claude', response: withNotes, chosenModel: '  Modelo 2 ·  razonamiento   alto ' } });
    expect(created.status).toBe(201);
    // Sin el campo, no se inventa nada; y un valor que no es texto se ignora
    await call(importEntry, '/api/simulation/entries', { method: 'POST', headers: owner.authHeaders, body: { model: 'grok', response: NVDA_AND_TSLA, chosenModel: 42 } });

    const rows = await query('SELECT model, notes, chosen_model FROM simulation_entries ORDER BY id');
    expect(rows).toEqual([
      { model: 'claude', notes: 'Mis stops saltan por ruido: los pongo más lejos.', chosen_model: 'Modelo 2 · razonamiento alto' },
      { model: 'grok', notes: null, chosen_model: null },
    ]);

    const open = await call(getSimulation, '/api/simulation', { headers: owner.authHeaders });
    expect(open.json.rounds[0].entries[0]).toMatchObject({ model: 'claude', chosenModel: 'Modelo 2 · razonamiento alto', notes: 'Mis stops saltan por ruido: los pongo más lejos.' });
    expect(open.json.rounds[0].entries[1]).toMatchObject({ model: 'grok', chosenModel: null, notes: null });

    // Liquidada la semana, el prompt de la siguiente lleva su nota; el de otro modelo, no
    const settled = await getSimulationState(owner.user.id, { now: AFTER_CLOSE });
    expect(settled.prompts.claude).toContain('TUS NOTAS\nLo que te dejaste escrito en semanas anteriores:\n- 2026-12-28: «Mis stops saltan por ruido: los pongo más lejos.»');
    expect(settled.prompts.grok).toContain('TUS NOTAS\nTodavía no te has dejado ninguna nota.');
    expect(settled.prompts.grok).not.toContain('Mis stops');
  });

  test('rechaza un modelo desconocido, un activo que Alpaca no tiene y un formato incorrecto', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();

    expect(await importModelResponse(user.id, { model: 'llama', response: NVDA_AND_TSLA }, { now: SATURDAY })).toMatchObject({ ok: false, status: 400, error: 'Modelo desconocido' });

    const unknown = await importModelResponse(user.id, { model: 'claude', response: answer([bet('NVDA', 'LARGO', 50), bet('ZZZZQ', 'LARGO', 50)]) }, { now: SATURDAY });
    expect(unknown).toMatchObject({ ok: false, status: 400 });
    expect(unknown.errors[0]).toContain('Alpaca no tiene precio de ZZZZQ');

    const badWeights = await importModelResponse(user.id, { model: 'claude', response: answer([bet('NVDA', 'LARGO', 50)]) }, { now: SATURDAY });
    expect(badWeights.errors).toEqual(['Los pesos suman 50 y deben sumar 100.']);

    expect(await query('SELECT * FROM simulation_rounds')).toHaveLength(0);
  });

  test('con la semana en curso no se puede importar', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();

    const result = await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: TUESDAY });
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(result.error).toContain('ya está en curso');
    expect(await query('SELECT * FROM simulation_rounds')).toHaveLength(0);
  });

  test('si Alpaca no responde o no está configurado, no se importa a ciegas', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });

    fetchMock = installFetchMock([{ match: /alpaca/, status: 500, response: {} }]);
    expect(await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY })).toMatchObject({ ok: false, status: 502 });

    process.env.ALPACA_API_KEY = '';
    expect(await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY })).toMatchObject({ ok: false, status: 503 });
    expect(await query('SELECT * FROM simulation_entries')).toHaveLength(0);
  });
});

describe('tipo de cada activo: acción o ETF', () => {
  const SPY_AND_NVDA = answer([bet('SPY', 'LARGO', 50), bet('NVDA', 'LARGO', 50)]);
  const storedTypes = async (model) => JSON.parse((await query('SELECT bets FROM simulation_entries WHERE model = ?', [model]))[0].bets).map((item) => `${item.ticker} ${item.assetType}`);

  test('se apunta al importar y no se vuelve a preguntar por un activo ya conocido', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();

    await importModelResponse(user.id, { model: 'claude', response: SPY_AND_NVDA }, { now: SATURDAY });
    expect(await storedTypes('claude')).toEqual(['SPY ETF', 'NVDA STOCK']);
    expect(typeCalls()).toHaveLength(2);
    expect(new URL(typeCalls()[0].url).searchParams.get('country')).toBe('United States');

    // Otro modelo repite SPY y añade TSLA: solo se pregunta por el nuevo
    await importModelResponse(user.id, { model: 'grok', response: answer([bet('SPY', 'LARGO', 50), bet('TSLA', 'CORTO', 50)]) }, { now: SATURDAY });
    expect(await storedTypes('grok')).toEqual(['SPY ETF', 'TSLA STOCK']);
    expect(typeCalls()).toHaveLength(3);

    const state = await getSimulationState(user.id, { now: SATURDAY });
    expect(state.rounds[0].entries[0].bets.map((item) => item.assetType)).toEqual(['ETF', 'STOCK']);
    expect(typeCalls()).toHaveLength(3);
  });

  test('si el proveedor falla, la respuesta se importa igual y el tipo se completa al abrir la página', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    fetchMock = installFetchMock([
      { match: /\/v2\/stocks\/snapshots/, response: snapshots },
      { match: /api\.twelvedata\.com\/etfs/, response: { code: 429, message: 'Sin créditos este minuto', status: 'error' } },
    ]);

    expect((await importModelResponse(user.id, { model: 'claude', response: SPY_AND_NVDA }, { now: SATURDAY })).ok).toBe(true);
    expect(await storedTypes('claude')).toEqual(['SPY null', 'NVDA null']);

    // Recién fallado no se insiste: la página no espera por un dato de presentación
    mockAlpaca();
    await getSimulationState(user.id, { now: SATURDAY + 60_000 });
    expect(typeCalls()).toHaveLength(0);
    expect(await storedTypes('claude')).toEqual(['SPY null', 'NVDA null']);

    // Pasado un rato se vuelve a preguntar y queda guardado
    const state = await getSimulationState(user.id, { now: SATURDAY + 11 * 60_000 });
    expect(typeCalls()).toHaveLength(2);
    expect(await storedTypes('claude')).toEqual(['SPY ETF', 'NVDA STOCK']);
    expect(state.rounds[0].entries[0].bets.map((item) => item.assetType)).toEqual(['ETF', 'STOCK']);

    await getSimulationState(user.id, { now: SATURDAY + 12 * 60_000 });
    expect(typeCalls()).toHaveLength(2);
  });
});

describe('quitar una respuesta', () => {
  test('antes de la apertura se puede; al quitar la última desaparece la ronda', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    const first = await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY });
    const second = await importModelResponse(user.id, { model: 'grok', response: NVDA_AND_TSLA }, { now: SATURDAY });

    expect(await removeModelResponse(user.id, first.entryId, { now: SATURDAY })).toEqual({ ok: true });
    expect(await query('SELECT * FROM simulation_rounds')).toHaveLength(1);

    // Quitada, ese modelo puede volver a importar
    expect((await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY })).ok).toBe(true);

    const [again] = await query("SELECT id FROM simulation_entries WHERE model = 'claude'");
    await removeModelResponse(user.id, Number(again.id), { now: SATURDAY });
    await removeModelResponse(user.id, second.entryId, { now: SATURDAY });
    expect(await query('SELECT * FROM simulation_rounds')).toHaveLength(0);
  });

  test('con la ronda empezada ya no; y nunca la de otra cuenta', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    const other = await createTestUser({ email: 'otra@test.com' });
    mockAlpaca();
    const { entryId } = await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY });

    expect(await removeModelResponse(other.user.id, entryId, { now: SATURDAY })).toMatchObject({ ok: false, status: 404 });
    expect(await removeModelResponse(user.id, 9999, { now: SATURDAY })).toMatchObject({ ok: false, status: 404 });
    expect(await removeModelResponse(user.id, entryId, { now: TUESDAY })).toMatchObject({ ok: false, status: 409 });
    expect(await query('SELECT * FROM simulation_entries')).toHaveLength(1);
  });
});

describe('precios de la semana y liquidación', () => {
  test('con la semana en curso guarda precios provisionales y no los vuelve a pedir en 10 minutos', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY });

    mockAlpaca('2026-12-29');
    const state = await getSimulationState(user.id, { now: TUESDAY });

    expect(barCalls()).toHaveLength(1);
    const params = new URL(barCalls()[0].url).searchParams;
    expect(params.get('symbols').split(',').sort()).toEqual(['NVDA', 'SPY', 'TSLA']);
    expect(params.get('start')).toBe('2026-12-28');
    expect(params.get('feed')).toBe('sip');
    // El feed consolidado gratuito no admite los últimos 15 minutos
    expect(Date.parse(params.get('end'))).toBe(TUESDAY - 16 * 60_000);

    expect(state.phase).toMatchObject({ type: 'running', weekStart: '2026-12-28' });
    expect(state.prompts).toBeNull();
    const [round] = state.rounds;
    expect(round.status).toBe('running');
    expect(round.benchmark).toMatchObject({ open: 700, high: 708, low: 699, close: 702 });

    const [entry] = round.entries;
    expect(entry.bets[0]).toMatchObject({ ticker: 'NVDA', open: 180, high: 199, low: 179, close: 198, targetHit: true, stopHit: false });
    expect(entry.bets[1]).toMatchObject({ ticker: 'TSLA', open: 400, high: 405, low: 370, close: 372 });
    // El martes NVDA llega a su objetivo de 195 y se vende ahí, aunque después siga subiendo
    expect(entry.bets[0]).toMatchObject({ exitReason: 'target', exitDate: '2026-12-29', exit: 195, entry: 180 });
    expect(entry.bets[0].withoutExitPct).toBeCloseTo(10, 6);
    // 60 % en un largo cerrado en +8,33 % y 40 % en un corto que baja un 7 %, menos comisiones
    expect(entry.grossPct).toBeCloseTo(0.6 * (195 / 180 - 1) * 100 + 0.4 * 7, 6);
    expect(entry.netPct).toBeLessThan(entry.grossPct);
    expect(entry.netPct).toBeGreaterThan(entry.grossPct - 0.6);

    const claude = state.standings.find((item) => item.key === 'claude');
    expect(claude.capital).toBe(1000);
    expect(claude.live.netPct).toBeCloseTo(entry.netPct, 6);

    const [stored] = await query("SELECT * FROM simulation_prices WHERE ticker = 'NVDA'");
    expect(JSON.parse(stored.bars)).toEqual([
      { d: '2026-12-28', o: 180, h: 186, l: 179, c: 185 },
      { d: '2026-12-29', o: 185, h: 199, l: 184, c: 198 },
    ]);

    await getSimulationState(user.id, { now: TUESDAY + 9 * 60_000 });
    expect(barCalls()).toHaveLength(1);
    await getSimulationState(user.id, { now: TUESDAY + 10 * 60_000 });
    expect(barCalls()).toHaveLength(2);
    expect(await query('SELECT * FROM simulation_prices')).toHaveLength(3);
  });

  test('tras el cierre liquida la ronda con el mini histórico y ya no pide nada más', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY });

    const state = await getSimulationState(user.id, { now: AFTER_CLOSE });
    expect(barCalls()).toHaveLength(1);

    const [round] = state.rounds;
    expect(round.status).toBe('settled');
    expect(round.entries[0].bets[0]).toMatchObject({ open: 180, high: 200, low: 179, close: 195 });
    expect(round.entries[0].bets[1]).toMatchObject({ open: 400, high: 405, low: 368, close: 376 });
    expect(round.benchmark.pct).toBeCloseTo(2, 6);

    const claude = state.standings.find((item) => item.key === 'claude');
    expect(claude.capital).toBeCloseTo(1000 * (1 + round.entries[0].netPct / 100), 6);
    expect(claude).toMatchObject({ weeks: 1, greenWeeks: 1, betsWon: 2, betsTotal: 2, live: null });
    expect(state.benchmark.capital).toBeCloseTo(1020, 6);

    // Ya está abierta la ventana de la semana siguiente y el prompt lleva el resultado
    expect(state.phase).toMatchObject({ type: 'open', weekStart: '2027-01-04' });
    expect(state.prompts.claude).toContain('- NVDA · LARGO · peso 60 · convicción 6\n  Tu tesis: «Tesis de NVDA»\n  Órdenes: stop 176.00 · objetivo 195.00\n  Entraste el lunes 28 a 180.00. Saliste el martes 29 a 195.00 por el objetivo.');
    expect(state.prompts.claude).toMatch(/neto \(\+8\.33 % antes de comisiones\)\. Sin esa orden habría acabado la semana en \+8\.33 %, también antes de comisiones\./);
    // Y lo que tiene abierto, por si quiere mantenerlo: NVDA ya se vendió en su objetivo
    expect(state.prompts.claude).toMatch(/ticker,direccion,precio_cierre,valor,peso_actual\nTSLA,CORTO,376\.00,\d+\.\d\d,\d\d\.\d\d\n```/);
    expect(state.curve.map((point) => point.number)).toEqual([0, 1]);
    expect(state.prompts.grok).toContain('Es tu primera semana');
    expect(state.pendingSettlement).toBe(false);

    await getSimulationState(user.id, { now: AFTER_CLOSE + 3 * 24 * 3600_000 });
    expect(barCalls()).toHaveLength(1);
  });

  test('compara con la cartera real de la cuenta: su rendimiento de la semana sobre los mismos 1.000 $', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    const other = await createTestUser({ email: 'otra@test.com' });
    mockAlpaca();
    await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY });

    const snapshot = (userId, iso, totalValue) => ({ userId, date: new Date(iso), totalInvested: 18000, totalValue });
    await createSnapshots([
      snapshot(user.id, '2026-12-27T14:00:38Z', 19000),
      snapshot(user.id, '2026-12-28T14:00:38Z', 20000), // la última foto antes de la apertura
      snapshot(other.user.id, '2026-12-28T14:10:00Z', 99999),
      snapshot(user.id, '2026-12-29T17:00:38Z', 20200),
      snapshot(user.id, '2026-12-31T21:00:38Z', 20400),
    ]);

    // Con la semana en curso, hasta la última foto
    const running = await getSimulationState(user.id, { now: TUESDAY });
    expect(running.rounds[0].owner.pct).toBeCloseTo(1, 8);
    expect(running.owner).toMatchObject({ capital: 1000, weeks: 0 });
    expect(running.owner.live.capital).toBeCloseTo(1010, 8);
    expect(running.curve[1]).toMatchObject({ number: 1, provisional: true });
    expect(running.curve[1].capital.owner).toBeCloseTo(1010, 8);

    const settled = await getSimulationState(user.id, { now: AFTER_CLOSE });
    expect(settled.rounds[0].owner.pct).toBeCloseTo(2, 8);
    expect(settled.owner).toMatchObject({ weeks: 1, greenWeeks: 1, live: null });
    expect(settled.owner.capital).toBeCloseTo(1020, 8);
    // La cartera real no entra en lo que lee ningún modelo
    expect(settled.prompts.claude).not.toMatch(/cartera real|20\.?[024]00/);
  });

  test('guarda los dividendos de la semana con sus sesiones: el largo los cobra, el corto los paga y el índice también', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    await importModelResponse(user.id, { model: 'claude', response: answer([bet('NVDA', 'LARGO', 60), bet('TSLA', 'CORTO', 40)]) }, { now: SATURDAY });
    const without = (await getSimulationState(user.id, { now: AFTER_CLOSE })).rounds[0];
    expect(dividendCalls()).toHaveLength(1);
    const params = new URL(dividendCalls()[0].url).searchParams;
    expect(params.get('symbols').split(',').sort()).toEqual(['NVDA', 'SPY', 'TSLA']);
    expect(Object.fromEntries(params)).toMatchObject({ types: 'cash_dividend', start: '2026-12-28', end: '2026-12-31' });

    // La misma semana con repartos: NVDA y TSLA el martes 29, el SPY el miércoles 30
    await resetDatabase();
    const again = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    await importModelResponse(again.user.id, { model: 'claude', response: answer([bet('NVDA', 'LARGO', 60), bet('TSLA', 'CORTO', 40)]) }, { now: SATURDAY });
    mockAlpaca('2026-12-31', { dividends: [['NVDA', '2026-12-29', 0.9], ['TSLA', '2026-12-29', 2], ['SPY', '2026-12-30', 1.4]] });
    const state = await getSimulationState(again.user.id, { now: AFTER_CLOSE });
    const [round] = state.rounds;
    const [nvda, tsla] = round.entries[0].bets;

    const [stored] = await query("SELECT bars FROM simulation_prices WHERE ticker = 'NVDA'");
    expect(JSON.parse(stored.bars).map((session) => session.dv ?? 0)).toEqual([0, 0.9, 0, 0]);
    expect((await query('SELECT dividends_at FROM simulation_rounds'))[0].dividends_at).toBe(AFTER_CLOSE / 1000);

    // NVDA entra a 180: 0,90 $ por acción son medio punto, casi entero tras la comisión de compra
    expect(nvda.dividendPct).toBeCloseTo((0.9 / 180 / 1.0025) * 100, 8);
    expect(nvda.netPct - without.entries[0].bets[0].netPct).toBeCloseTo(nvda.dividendPct, 8);
    // TSLA está en corto a 400: paga los 2 $
    expect(tsla.dividendPct).toBeCloseTo(-0.5, 8);
    expect(tsla.netPct - without.entries[0].bets[1].netPct).toBeCloseTo(-0.5, 8);
    // El índice, que entra el lunes a 700, cobra 1,40 $
    expect(round.benchmark.pct - without.benchmark.pct).toBeCloseTo(0.2, 8);

    // Liquidada y con sus dividendos, ya no se vuelve a preguntar
    await getSimulationState(again.user.id, { now: AFTER_CLOSE + 24 * 3600_000 });
    expect(dividendCalls()).toHaveLength(1);
  });

  test('si los dividendos no se pueden consultar, la ronda se liquida igual y se piden al volver a abrir la página', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    await importModelResponse(user.id, { model: 'claude', response: answer([bet('NVDA', 'LARGO', 100)]) }, { now: SATURDAY });

    mockAlpaca('2026-12-31', { dividendsFail: true });
    const first = await getSimulationState(user.id, { now: AFTER_CLOSE });
    expect(first.rounds[0].status).toBe('settled');
    expect(first.priceWarning).toBeNull();
    expect(first.rounds[0].entries[0].bets[0].dividendPct).toBe(0);
    expect((await query('SELECT dividends_at FROM simulation_rounds'))[0].dividends_at).toBeNull();

    // Al día siguiente Alpaca responde: se añaden a las sesiones guardadas, sin volver a pedir las barras
    mockAlpaca('2026-12-31', { dividends: [['NVDA', '2026-12-30', 0.9]] });
    const later = await getSimulationState(user.id, { now: AFTER_CLOSE + 24 * 3600_000 });
    expect(barCalls()).toHaveLength(0);
    expect(dividendCalls()).toHaveLength(1);
    expect(later.rounds[0].entries[0].bets[0].dividendPct).toBeGreaterThan(0.49);
    const [stored] = await query("SELECT bars FROM simulation_prices WHERE ticker = 'NVDA'");
    expect(JSON.parse(stored.bars)[2]).toMatchObject({ d: '2026-12-30', dv: 0.9 });

    await getSimulationState(user.id, { now: AFTER_CLOSE + 48 * 3600_000 });
    expect(dividendCalls()).toHaveLength(1);
  });

  test('si stop y objetivo se alcanzan el mismo día, pide los minutos de esa sesión y resuelve el orden', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    await importModelResponse(user.id, { model: 'claude', response: answer([bet('AAPL', 'LARGO', 100, { objetivo: 280, stop: 260 })]) }, { now: SATURDAY });

    // Primero sube a 281 y después cae a 259; el último minuto ya es de fuera de la sesión
    const minute = (time, o, h, l) => ({ t: `2026-12-28T${time}:00Z`, o, h, l, c: o });
    const minutes = [minute('14:30', 270.1, 272, 269), minute('14:31', 272, 281, 271), minute('14:32', 275, 276, 259), minute('21:00', 262, 262, 262)];
    const isMinutes = (url) => new URL(url).searchParams.get('timeframe') === '1Min';
    const minuteCalls = () => barCalls().filter((item) => isMinutes(item.url));
    const withMinutes = (answerMinutes) => {
      fetchMock.restore();
      fetchMock = installFetchMock([
        { match: /\/v2\/stocks\/snapshots/, response: snapshots },
        { match: /\/v2\/stocks\/bars/, response: (url) => (isMinutes(url) ? answerMinutes() : barsUntil('2026-12-29')(url)) },
      ]);
    };

    withMinutes(() => ({ bars: { AAPL: minutes }, next_page_token: null }));
    const state = await getSimulationState(user.id, { now: TUESDAY });

    expect(minuteCalls()).toHaveLength(1);
    const params = new URL(minuteCalls()[0].url).searchParams;
    expect(params.get('symbols')).toBe('AAPL');
    expect(params.get('start')).toBe('2026-12-28T14:30:00.000Z');
    expect(params.get('end')).toBe('2026-12-28T21:00:00.000Z');

    // Con la barra diaria sola habría contado el stop; minuto a minuto, el objetivo fue antes
    expect(state.rounds[0].entries[0].bets[0]).toMatchObject({ exitReason: 'target', exit: 280, exitDate: '2026-12-28', entry: 270, orderPending: false });
    expect(state.priceWarning).toBeNull();

    const stored = async () => JSON.parse((await query("SELECT bars FROM simulation_prices WHERE ticker = 'AAPL'"))[0].bars);
    expect((await stored())[0]).toEqual({ d: '2026-12-28', o: 270, h: 281, l: 259, c: 262, m: [[270.1, 272, 269], [272, 281, 271], [275, 276, 259]], mc: 1 });
    expect((await stored())[1]).toEqual({ d: '2026-12-29', o: 262, h: 265, l: 261, c: 264 });

    // Al renovar los precios diarios el detalle se conserva y no se vuelve a pedir
    const later = await getSimulationState(user.id, { now: TUESDAY + 10 * 60_000 });
    expect(minuteCalls()).toHaveLength(1);
    expect((await stored())[0].m).toHaveLength(3);
    expect(later.rounds[0].entries[0].bets[0]).toMatchObject({ exitReason: 'target', exit: 280 });
  });

  test('si no se puede pedir el detalle por minutos, cuenta el peor caso y lo avisa', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    await importModelResponse(user.id, { model: 'claude', response: answer([bet('AAPL', 'LARGO', 100, { objetivo: 280, stop: 260 })]) }, { now: SATURDAY });

    fetchMock.restore();
    fetchMock = installFetchMock([
      { match: /timeframe=1Min/, status: 500, response: {} },
      { match: /\/v2\/stocks\/bars/, response: barsUntil('2026-12-29') },
    ]);
    const state = await getSimulationState(user.id, { now: TUESDAY });

    expect(state.rounds[0].entries[0].bets[0]).toMatchObject({ exitReason: 'stop', exit: 260, orderPending: true });
    expect(state.priceWarning).toContain('No se ha podido comprobar el orden de las órdenes de algún día (HTTP 500)');

    // Alpaca responde, pero no tiene minutos de ese día: queda el peor caso y no se insiste
    fetchMock.restore();
    fetchMock = installFetchMock([{ match: /\/v2\/stocks\/bars/, response: (url) => (url.includes('timeframe=1Min') ? { bars: {}, next_page_token: null } : barsUntil('2026-12-29')(url)) }]);
    const empty = await getSimulationState(user.id, { now: TUESDAY + 10 * 60_000 });
    expect(empty.rounds[0].entries[0].bets[0]).toMatchObject({ exitReason: 'stop', orderPending: false });
    expect(empty.priceWarning).toBeNull();
    const calls = fetchMock.calls.length;
    await getSimulationState(user.id, { now: TUESDAY + 11 * 60_000 });
    expect(fetchMock.calls.length).toBe(calls);
  });

  test('si a Alpaca aún le falta la última sesión, la ronda sigue sin liquidar y lo avisa en el prompt', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY });

    mockAlpaca('2026-12-30');
    const state = await getSimulationState(user.id, { now: AFTER_CLOSE });
    expect(state.rounds[0].status).toBe('closing');
    expect(state.pendingSettlement).toBe(true);
    expect(state.prompts.claude).toContain('Es tu primera semana');

    mockAlpaca('2026-12-31');
    const later = await getSimulationState(user.id, { now: AFTER_CLOSE + 10 * 60_000 });
    expect(later.rounds[0].status).toBe('settled');
  });

  test('si Alpaca falla se enseñan los últimos precios guardados, con un aviso', async () => {
    const { user } = await createTestUser({ email: OWNER_EMAIL });
    mockAlpaca();
    await importModelResponse(user.id, { model: 'claude', response: NVDA_AND_TSLA }, { now: SATURDAY });
    mockAlpaca('2026-12-28');
    await getSimulationState(user.id, { now: at('2026-12-28T20:00:00Z') });

    fetchMock.restore();
    fetchMock = installFetchMock([{ match: /alpaca/, status: 500, response: {} }]);
    const state = await getSimulationState(user.id, { now: TUESDAY });

    expect(state.priceWarning).toContain('No se han podido actualizar los precios (HTTP 500)');
    expect(state.rounds[0].entries[0].bets[0]).toMatchObject({ open: 180, close: 185 });
  });
});
