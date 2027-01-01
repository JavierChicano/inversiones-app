/**
 * «Simulación IA»: estado de la simulación, importación de respuestas y precios semanales.
 *
 * Durante la semana nadie toca nada. Los precios se piden a Alpaca cuando se abre la página: la
 * entrada (apertura de la primera sesión), el máximo, el mínimo y el cierre de la semana salen de
 * las barras diarias, que Alpaca conserva, así que da igual cuándo se mire. Cuando la semana ha
 * cerrado y sus barras están completas, la ronda queda liquidada y ya no se vuelve a pedir nada.
 *
 * Una barra diaria no dice en qué orden se alcanzaron dos precios. Cuando eso decide el resultado
 * de una apuesta (su stop y su objetivo el mismo día, o su objetivo el día en que entra), se pide
 * el detalle por minutos de esa sesión y de ese activo, una sola vez, y se guarda con sus barras.
 */

import {
  createEntry,
  deleteEntry,
  deleteRound,
  findEntriesByRounds,
  findEntryOfUser,
  findOrCreateRound,
  findPricesByRounds,
  findRoundsByUser,
  savePrices,
  updateEntryBets,
  updatePriceBars,
  updateRound,
} from '../repository/simulation.repository.js';
import { findSnapshotsAt } from '../repository/portfolio.repository.js';
import { findStakingEventsByUser } from '../repository/staking.repository.js';
import { findAllUserTransactions } from '../repository/transaction.repository.js';
import { parseModelResponse } from '../simulation/importResponse.js';
import { ownerPeriods, ownerWeeklyPct } from '../simulation/owner.js';
import { buildPrompt } from '../simulation/prompt.js';
import { buildSimulationView } from '../simulation/results.js';
import {
  BENCHMARK,
  COMMISSION_RATE,
  INITIAL_CAPITAL,
  MAX_CHOSEN_MODEL_LENGTH,
  MODELS,
  OWNER,
  PROMPT_VERSION,
} from '../simulation/rules.js';
import { getPhase, getWeek, sessionBounds } from '../simulation/week.js';
import { buildPortfolio } from '../utils/portfolio.js';
import {
  describeAlpacaError,
  fetchAlpacaDailyBars,
  fetchAlpacaDividends,
  fetchAlpacaMinuteBars,
  fetchAlpacaStockPrices,
  isAlpacaConfigured,
} from './alpaca.service.js';
import { fetchUsEquityKind, getTwelveDataApiKey } from './assetData.service.js';

const MINUTE_MS = 60_000;

/** El feed consolidado gratuito va con 15 minutos de retraso; se deja un minuto más de margen */
export const PRICE_DELAY_MS = 16 * MINUTE_MS;

/** Con la semana en curso, los precios provisionales se renuevan como mucho cada 10 minutos */
export const PRICE_REFRESH_MS = 10 * MINUTE_MS;

/** Tras el cierre se espera a que la última barra diaria sea definitiva antes de liquidar */
export const SETTLE_DELAY_MS = 20 * MINUTE_MS;

/** Límite superior de la petición de barras de una semana ya cerrada */
const END_MARGIN_MS = 4 * 60 * MINUTE_MS;

/** Resolver una sesión puede destapar otra duda más adelante en la semana: se da alguna vuelta más */
const INTRADAY_PASSES = 3;

/** Tipos de activo que se preguntan de una vez: el plan gratuito de Twelve Data da 8 créditos por minuto */
const ASSET_TYPE_LOOKUPS = 6;

/** Si el proveedor de tipos falla, no se le vuelve a preguntar en un rato (la página no debe esperar por ello) */
const ASSET_TYPE_COOLDOWN_MS = 10 * MINUTE_MS;
let assetTypeFailedAt = null;

/** Con la ventana abierta, el último precio de cada activo apostado se renueva como mucho cada 5 minutos */
const REFERENCE_PRICE_TTL_MS = 5 * MINUTE_MS;
let referenceCache = null;

/** Olvida lo que el proceso recuerda entre peticiones (para los tests, que comparten proceso) */
export function resetSimulationCaches() {
  assetTypeFailedAt = null;
  referenceCache = null;
}

function parseBets(value) {
  try {
    const bets = JSON.parse(value);
    return Array.isArray(bets) ? bets : [];
  } catch {
    return [];
  }
}

function needsPrices(round, week, now) {
  if (round.settledAt || now < week.lockAt + PRICE_DELAY_MS) return false;
  const updatedAt = round.pricesUpdatedAt ? new Date(round.pricesUpdatedAt).getTime() : null;
  if (updatedAt === null || now - updatedAt >= PRICE_REFRESH_MS) return true;
  // Primera consulta tras el cierre: aunque los precios sean recientes, hay que pedir los definitivos
  const settleFrom = week.closeAt + SETTLE_DELAY_MS;
  return now >= settleFrom && updatedAt < settleFrom;
}

/**
 * Lo que ya se guardó de cada sesión de un activo además de sus precios: el detalle por minutos
 * (`m`, `mc`) y el dividendo del día (`dv`). fecha → { m, mc, dv }
 */
function sessionExtras(row) {
  return new Map(
    parseBets(row?.bars)
      .filter((bar) => bar && (Array.isArray(bar.m) || bar.mc || bar.dv > 0))
      .map((bar) => [bar.d, { ...(Array.isArray(bar.m) ? { m: bar.m } : {}), ...(bar.mc ? { mc: 1 } : {}), ...(bar.dv > 0 ? { dv: bar.dv } : {}) }])
  );
}

/**
 * Una sesión con el dividendo que toca: el de `dividends` (fecha → importe por acción) o, si no se
 * han podido consultar (`null`), el que ya tuviera guardado.
 */
function withDividend(session, dividends) {
  if (!dividends) return session;
  const next = { ...session };
  delete next.dv;
  const amount = dividends.get(session.d);
  return amount > 0 ? { ...next, dv: amount } : next;
}

const dividendsByDate = (list) => new Map((list || []).map((item) => [item.date, item.amount]));

/**
 * Resumen semanal de un activo a partir de sus sesiones; null si no cotizó esa semana.
 * `extras` es lo que ya tuviera guardado alguna sesión (minutos, dividendo): se conserva.
 * `dividends`: los de la semana recién consultados, o null si la consulta ha fallado.
 */
function weeklyPrice(ticker, sessions, week, extras = new Map(), dividends = null) {
  const inWeek = (sessions || []).filter((bar) => bar.date >= week.firstSession && bar.date <= week.lastSession);
  if (inWeek.length === 0) return null;

  return {
    ticker,
    open: inWeek[0].open,
    high: Math.max(...inWeek.map((bar) => bar.high)),
    low: Math.min(...inWeek.map((bar) => bar.low)),
    close: inWeek[inWeek.length - 1].close,
    bars: JSON.stringify(inWeek.map((bar) => withDividend({ d: bar.date, o: bar.open, h: bar.high, l: bar.low, c: bar.close, ...extras.get(bar.date) }, dividends))),
  };
}

/**
 * Dividendos que reparten esos activos en la semana. No bloquean nada: si la consulta falla
 * devuelve null, se sigue con los que hubiera guardados y se vuelve a pedir más tarde.
 * @returns {Promise<Map<string, Array<{ date: string, amount: number }>>|null>}
 */
async function weekDividends(symbols, week) {
  try {
    return await fetchAlpacaDividends(symbols, { start: week.firstSession, end: week.lastSession });
  } catch (error) {
    console.warn(`Simulación: no se pudieron consultar los dividendos de la semana ${week.weekStart} (${describeAlpacaError(error)})`);
    return null;
  }
}

/** Pide a Alpaca las barras y los dividendos de la semana, los guarda y liquida la ronda si ya son los definitivos */
async function refreshRoundPrices(round, tickers, week, now) {
  const end = new Date(Math.min(now - PRICE_DELAY_MS, week.closeAt + END_MARGIN_MS)).toISOString();
  const symbols = [...new Set([...tickers, BENCHMARK.ticker])];
  const [bars, stored, dividends] = await Promise.all([
    fetchAlpacaDailyBars(symbols, { start: week.firstSession, end }),
    findPricesByRounds([round.id]),
    weekDividends(symbols, week),
  ]);
  const extrasOf = new Map(stored.map((row) => [row.ticker, sessionExtras(row)]));

  await savePrices(
    round.id,
    symbols
      .map((ticker) => weeklyPrice(ticker, bars.get(ticker), week, extrasOf.get(ticker), dividends && dividendsByDate(dividends.get(ticker))))
      .filter(Boolean)
  );

  // La referencia cotiza todos los días: si ya tiene la última sesión, la semana está completa
  const isComplete = (bars.get(BENCHMARK.ticker) || []).some((bar) => bar.date === week.lastSession);
  const changes = {
    pricesUpdatedAt: new Date(now),
    settledAt: isComplete && now >= week.closeAt + SETTLE_DELAY_MS ? new Date(now) : null,
    // Sin fecha, los dividendos de la ronda se vuelven a pedir aunque ya esté liquidada
    dividendsAt: dividends ? new Date(now) : null,
  };

  await updateRound(round.id, changes);
  Object.assign(round, changes);
}

/**
 * Dividendos de una ronda ya liquidada que se quedó sin ellos: porque se liquidó antes de que se
 * contaran o porque aquella consulta falló. Se añaden a las sesiones guardadas, una sola vez.
 */
async function backfillDividends(round, week, now) {
  const stored = await findPricesByRounds([round.id]);
  const dividends = await weekDividends(stored.map((row) => row.ticker), week);
  if (!dividends) return;

  for (const row of stored) {
    const byDate = dividendsByDate(dividends.get(row.ticker));
    const bars = JSON.stringify(parseBets(row.bars).map((session) => withDividend(session, byDate)));
    if (bars !== row.bars) await updatePriceBars(row.id, bars);
  }

  const changes = { dividendsAt: new Date(now) };
  await updateRound(round.id, changes);
  Object.assign(round, changes);
}

/**
 * Rendimiento de la cartera real del usuario en cada semana jugada (ver lib/simulation/owner.js).
 * Es una referencia: si falla, la simulación se enseña igual, sin ella.
 * @returns {Promise<Record<string, number|null>>}
 */
async function loadOwnerPct(userId, rounds, now) {
  const weeks = rounds.map((round) => getWeek(round.weekStart)).filter(Boolean);
  const periods = ownerPeriods(weeks, now);
  if (periods.length === 0) return {};

  try {
    const [snapshots, transactions, stakingEvents] = await Promise.all([
      findSnapshotsAt(userId, periods.flatMap((period) => [period.from, period.to])),
      findAllUserTransactions(userId),
      findStakingEventsByUser(userId),
    ]);
    return ownerWeeklyPct(periods, snapshots, buildPortfolio(transactions, stakingEvents).realizedTrades);
  } catch (error) {
    console.error('Simulación: no se pudo calcular el rendimiento de la cartera real:', error);
    return {};
  }
}

/**
 * Sesiones de las que hay que pedir el detalle por minutos: las que el cálculo señala como dudosas
 * y, en las rondas cuyos precios se acaban de renovar, las que lo tienen a medias (el día seguía).
 */
function intradayWanted(unresolved, prices, refreshedRounds, alreadyTried) {
  const wanted = new Map(unresolved.map((item) => [`${item.roundId}|${item.ticker}|${item.date}`, item]));

  for (const row of prices.filter((item) => refreshedRounds.has(item.roundId))) {
    for (const bar of parseBets(row.bars)) {
      if (Array.isArray(bar?.m) && !bar.mc) wanted.set(`${row.roundId}|${row.ticker}|${bar.d}`, { roundId: row.roundId, ticker: row.ticker, date: bar.d });
    }
  }

  return [...wanted].filter(([key]) => !alreadyTried.has(key)).map(([key, item]) => ({ key, ...item }));
}

/** Pide a Alpaca los minutos de esas sesiones y los guarda dentro de las barras de cada activo */
async function saveIntraday(wanted, prices, now) {
  const limit = now - PRICE_DELAY_MS;
  const dates = [...new Set(wanted.map((item) => item.date))];
  const minutesOf = new Map();

  for (const date of dates) {
    const { openAt, closeAt } = sessionBounds(date);
    if (limit <= openAt) continue;

    const tickers = [...new Set(wanted.filter((item) => item.date === date).map((item) => item.ticker))];
    const bars = await fetchAlpacaMinuteBars(tickers, { start: new Date(openAt).toISOString(), end: new Date(Math.min(closeAt, limit)).toISOString() });
    for (const ticker of tickers) {
      minutesOf.set(`${ticker}|${date}`, {
        m: (bars.get(ticker) || []).filter((bar) => bar.time >= openAt && bar.time < closeAt).map((bar) => [bar.open, bar.high, bar.low]),
        // Con la sesión ya cerrada el detalle es definitivo, aunque venga vacío: no se vuelve a pedir
        complete: limit >= closeAt,
      });
    }
  }

  const rows = new Map();
  for (const item of wanted) {
    const detail = minutesOf.get(`${item.ticker}|${item.date}`);
    const row = prices.find((price) => price.roundId === item.roundId && price.ticker === item.ticker);
    if (!detail || !row) continue;

    const bars = rows.get(row.id) ?? parseBets(row.bars);
    const bar = bars.find((session) => session?.d === item.date);
    if (!bar) continue;
    bar.m = detail.m;
    if (detail.complete) bar.mc = 1;
    rows.set(row.id, bars);
  }

  for (const [id, bars] of rows) await updatePriceBars(id, JSON.stringify(bars));
}

/** Tipo (acción o ETF) de cada activo que ya aparece, con su tipo, en alguna apuesta guardada */
function knownAssetTypes(entries) {
  const known = new Map();
  for (const entry of entries) {
    for (const bet of parseBets(entry.bets)) {
      if (bet?.assetType) known.set(bet.ticker, bet.assetType);
    }
  }
  return known;
}

/**
 * Tipo de cada activo: el que ya se conoce o, si no, el que diga Twelve Data. Es un dato de
 * presentación, así que nunca bloquea: lo que no se pueda averiguar ahora se queda sin tipo y se
 * vuelve a intentar al abrir la página.
 * @param {string[]} tickers
 * @param {Map<string, string>} known
 * @param {number} now
 * @returns {Promise<Map<string, string>>} solo los que se han podido resolver
 */
async function resolveAssetTypes(tickers, known, now) {
  const types = new Map();
  const missing = [];
  for (const ticker of new Set(tickers)) {
    if (known.has(ticker)) types.set(ticker, known.get(ticker));
    else missing.push(ticker);
  }

  const inCooldown = assetTypeFailedAt !== null && now - assetTypeFailedAt >= 0 && now - assetTypeFailedAt < ASSET_TYPE_COOLDOWN_MS;
  if (missing.length === 0 || !getTwelveDataApiKey() || inCooldown) return types;

  const asked = missing.slice(0, ASSET_TYPE_LOOKUPS);
  const answers = await Promise.allSettled(asked.map((ticker) => fetchUsEquityKind(ticker)));
  answers.forEach((answer, index) => {
    if (answer.status === 'fulfilled') {
      types.set(asked[index], answer.value);
    } else {
      assetTypeFailedAt = now;
      console.warn(`Simulación: no se pudo saber el tipo de ${asked[index]}: ${answer.reason?.message ?? answer.reason}`);
    }
  });

  return types;
}

/** Completa el tipo de activo de las apuestas guardadas que aún no lo tienen */
async function fillAssetTypes(entries, now) {
  const pending = entries
    .map((entry) => ({ entry, bets: parseBets(entry.bets) }))
    .filter(({ bets }) => bets.some((bet) => bet && !bet.assetType));
  if (pending.length === 0) return;

  const types = await resolveAssetTypes(pending.flatMap(({ bets }) => bets.filter((bet) => !bet.assetType).map((bet) => bet.ticker)), knownAssetTypes(entries), now);

  for (const { entry, bets } of pending) {
    if (!bets.some((bet) => !bet.assetType && types.has(bet.ticker))) continue;
    entry.bets = JSON.stringify(bets.map((bet) => (bet.assetType ? bet : { ...bet, assetType: types.get(bet.ticker) ?? null })));
    await updateEntryBets(entry.id, entry.bets);
  }
}

/** Filas de la base de datos de un usuario, con los precios puestos al día si toca */
async function loadSimulation(userId, now, { refresh }) {
  const rounds = await findRoundsByUser(userId);
  const roundIds = rounds.map((round) => round.id);
  const entries = await findEntriesByRounds(roundIds);
  const refreshedRounds = new Set();
  let priceWarning = null;

  if (refresh) {
    try {
      await fillAssetTypes(entries, now);
    } catch (error) {
      console.error('Simulación: no se pudieron completar los tipos de activo:', error);
    }
  }

  if (refresh) {
    for (const round of rounds) {
      const week = getWeek(round.weekStart);
      if (!week || !needsPrices(round, week, now)) continue;

      if (!isAlpacaConfigured()) {
        priceWarning = 'Faltan las claves de Alpaca: no se pueden pedir los precios de la semana.';
        break;
      }

      const tickers = entries
        .filter((entry) => entry.roundId === round.id)
        .flatMap((entry) => parseBets(entry.bets).map((bet) => bet.ticker));

      try {
        await refreshRoundPrices(round, tickers, week, now);
        refreshedRounds.add(round.id);
      } catch (error) {
        console.error(`Simulación: no se pudieron pedir los precios de la semana ${round.weekStart}:`, error);
        priceWarning = `No se han podido actualizar los precios (${describeAlpacaError(error)}). Se enseñan los últimos guardados.`;
      }
    }
  }

  // Rondas liquidadas que aún no tienen sus dividendos: se piden ahora, sin bloquear la página
  if (refresh && isAlpacaConfigured()) {
    for (const round of rounds.filter((item) => item.settledAt && !item.dividendsAt)) {
      const week = getWeek(round.weekStart);
      if (!week) continue;
      try {
        await backfillDividends(round, week, now);
      } catch (error) {
        console.error(`Simulación: no se pudieron guardar los dividendos de la semana ${round.weekStart}:`, error);
      }
    }
  }

  // La cartera real solo hace falta para pintar la página, no para preparar un prompt
  let [prices, ownerPct] = await Promise.all([findPricesByRounds(roundIds), refresh ? loadOwnerPct(userId, rounds, now) : {}]);
  let view = buildSimulationView({ rounds, entries, prices, now, ownerPct });

  // Donde el orden dentro de un día decide una apuesta, se pide el detalle por minutos y se recalcula
  if (refresh && isAlpacaConfigured()) {
    const tried = new Set();

    for (let pass = 0; pass < INTRADAY_PASSES; pass += 1) {
      const wanted = intradayWanted(view.intraday, prices, pass === 0 ? refreshedRounds : new Set(), tried);
      if (wanted.length === 0) break;
      wanted.forEach((item) => tried.add(item.key));

      try {
        await saveIntraday(wanted, prices, now);
      } catch (error) {
        console.error('Simulación: no se pudo pedir el detalle por minutos:', error);
        priceWarning ??= `No se ha podido comprobar el orden de las órdenes de algún día (${describeAlpacaError(error)}). De momento cuenta el peor caso.`;
        break;
      }

      prices = await findPricesByRounds(roundIds);
      view = buildSimulationView({ rounds, entries, prices, now, ownerPct });
    }
  }

  return { view, priceWarning };
}

function weekPrompts(week, view) {
  const commissionRate = view.rounds.find((round) => round.weekStart === week.weekStart)?.commissionRate ?? COMMISSION_RATE;
  return Object.fromEntries(
    MODELS.map((model) => [model.key, buildPrompt({ modelKey: model.key, week, rounds: view.rounds, commissionRate })])
  );
}

/**
 * Último precio de los activos de la semana que aún no ha empezado: una referencia para leer el
 * objetivo, el stop y la entrada de cada apuesta mientras la ventana está abierta. No entra en
 * ningún cálculo; si Alpaca no responde, simplemente no se enseña.
 * @returns {Promise<Record<string, number>>}
 */
async function loadReferencePrices(round, now) {
  const tickers = [...new Set((round?.entries ?? []).flatMap((entry) => entry.bets.map((bet) => bet.ticker)))].sort();
  if (tickers.length === 0 || !isAlpacaConfigured()) return {};

  const key = tickers.join(',');
  const age = referenceCache ? now - referenceCache.at : null;
  if (referenceCache?.key === key && age >= 0 && age < REFERENCE_PRICE_TTL_MS) return referenceCache.prices;

  try {
    const prices = Object.fromEntries(await fetchAlpacaStockPrices(tickers, { now }));
    referenceCache = { key, at: now, prices };
    return prices;
  } catch (error) {
    console.warn(`Simulación: no se pudo pedir el último precio de los activos de la semana (${describeAlpacaError(error)})`);
    return {};
  }
}

/**
 * Todo lo que pinta la página.
 * @param {string} userId
 * @param {{ now?: number }} [options]
 */
export async function getSimulationState(userId, { now = Date.now() } = {}) {
  const { view, priceWarning } = await loadSimulation(userId, now, { refresh: true });
  const phase = getPhase(now);
  const isOpen = phase.type === 'open';
  const referencePrices = isOpen ? await loadReferencePrices(view.rounds.find((round) => round.weekStart === phase.week.weekStart), now) : {};

  return {
    now: new Date(now).toISOString(),
    phase: {
      type: phase.type,
      weekStart: phase.week.weekStart,
      firstSession: phase.week.firstSession,
      lastSession: phase.week.lastSession,
      sessions: phase.week.sessions.length,
      lockAt: new Date(phase.week.lockAt).toISOString(),
      closeAt: new Date(phase.week.closeAt).toISOString(),
    },
    models: MODELS,
    benchmarkInfo: BENCHMARK,
    ownerInfo: OWNER,
    rules: {
      initialCapital: INITIAL_CAPITAL,
      commissionRate: COMMISSION_RATE,
      promptVersion: PROMPT_VERSION,
    },
    rounds: view.rounds,
    standings: view.standings,
    benchmark: view.benchmark,
    owner: view.owner,
    curve: view.curve,
    // Con la ventana abierta, el prompt de cada modelo para esa semana (lleva su historial)
    prompts: isOpen ? weekPrompts(phase.week, view) : null,
    // Una semana anterior sin liquidar todavía no sale en el historial de los prompts
    pendingSettlement: isOpen && view.rounds.some((round) => round.status === 'closing'),
    // Con la ventana abierta, el último precio de cada activo apostado: { ticker: precio }
    referencePrices,
    priceWarning,
  };
}

const failure = (error, status = 400, errors = null) => ({ ok: false, error, status, errors });

/**
 * Importa la respuesta de un modelo para la semana cuya ventana está abierta.
 * @param {string} userId
 * @param {{ model: string, response: string, chosenModel?: string|null }} input - `chosenModel`: el
 *   modelo y el modo que se eligió al preguntar; el modelo solo declara lo que cree ser
 * @param {{ now?: number }} [options]
 * @returns {Promise<{ ok: true, entryId: number } | { ok: false, error: string, status: number, errors: string[]|null }>}
 */
export async function importModelResponse(userId, { model, response, chosenModel = null }, { now = Date.now() } = {}) {
  const participant = MODELS.find((item) => item.key === model);
  if (!participant) return failure('Modelo desconocido');

  const parsed = parseModelResponse(response);
  if (!parsed.ok) return failure('La respuesta no cumple el formato', 400, parsed.errors);

  const phase = getPhase(now);
  if (phase.type !== 'open') {
    return failure('La ronda de esta semana ya está en curso: se cerró con la apertura de Wall Street. La siguiente se abre cuando cierre la semana.', 409);
  }

  if (!isAlpacaConfigured()) {
    return failure('No se pueden comprobar los activos: faltan las claves de Alpaca.', 503);
  }

  const tickers = parsed.data.bets.map((bet) => bet.ticker);
  let known;
  try {
    known = await fetchAlpacaStockPrices(tickers, { now });
  } catch (error) {
    return failure(`No se han podido comprobar los activos en Alpaca (${describeAlpacaError(error)}). Vuelve a intentarlo.`, 502);
  }

  const unknown = tickers.filter((ticker) => !known.has(ticker));
  if (unknown.length > 0) {
    return failure('La respuesta no cumple el formato', 400, [
      `Alpaca no tiene precio de ${unknown.join(', ')}. Solo valen acciones y ETF que coticen en EE. UU.`,
    ]);
  }

  // El prompt se guarda tal como se le enseñó: con el historial del modelo hasta la semana anterior
  const { view } = await loadSimulation(userId, now, { refresh: false });
  const round = await findOrCreateRound({ userId, weekStart: phase.week.weekStart, commissionRate: COMMISSION_RATE });

  // Acción o ETF: se apunta con la apuesta. Si ahora no se puede saber, se completa más tarde
  const allRounds = await findRoundsByUser(userId);
  const types = await resolveAssetTypes(tickers, knownAssetTypes(await findEntriesByRounds(allRounds.map((item) => item.id))), now).catch(() => new Map());
  const bets = parsed.data.bets.map((item) => ({ ...item, assetType: types.get(item.ticker) ?? null }));

  const entry = await createEntry({
    roundId: round.id,
    model,
    modelVersion: parsed.data.modelVersion,
    modelEffort: parsed.data.modelEffort,
    chosenModel: typeof chosenModel === 'string' ? chosenModel.replace(/\s+/g, ' ').trim().slice(0, MAX_CHOSEN_MODEL_LENGTH) || null : null,
    notes: parsed.data.notes,
    promptVersion: PROMPT_VERSION,
    prompt: buildPrompt({ modelKey: model, week: phase.week, rounds: view.rounds, commissionRate: round.commissionRate }),
    response,
    bets: JSON.stringify(bets),
    importedAt: new Date(now),
  });

  if (!entry) {
    return failure(`${participant.name} ya tiene respuesta esta semana. Quítala antes si quieres sustituirla.`, 409);
  }

  return { ok: true, entryId: entry.id };
}

/**
 * Quita una respuesta importada. Solo mientras su ronda no ha empezado: después ya no se toca.
 * @returns {Promise<{ ok: true } | { ok: false, error: string, status: number, errors: null }>}
 */
export async function removeModelResponse(userId, entryId, { now = Date.now() } = {}) {
  const found = await findEntryOfUser(entryId, userId);
  if (!found) return failure('Respuesta no encontrada', 404);

  const week = getWeek(found.round.weekStart);
  if (!week || now >= week.lockAt) {
    return failure('La ronda ya ha empezado: sus respuestas no se pueden cambiar.', 409);
  }

  await deleteEntry(found.entry.id);

  const remaining = await findEntriesByRounds([found.round.id]);
  if (remaining.length === 0) await deleteRound(found.round.id);

  return { ok: true };
}
