/**
 * Cálculo de resultados de «Simulación IA». Todo es derivado: en la base de datos solo hay
 * apuestas y precios, y de ahí salen los porcentajes, el capital de cada modelo y la clasificación.
 *
 * Cada modelo lleva una cartera que pasa de una semana a la siguiente:
 *  - Lo nuevo se compra en la apertura de la primera sesión de la semana o, si el modelo fijó un
 *    precio de entrada, cuando el mercado llega a él. Si no llega, ese dinero no se invierte.
 *  - El stop y el objetivo son órdenes: cuando el precio alcanza uno, la posición se vende ahí y
 *    ese dinero queda sin invertir hasta la semana siguiente.
 *  - Al cierre de la última sesión no se vende nada: lo que sigue abierto se valora a ese cierre.
 *    Al empezar la semana siguiente se vende, a ese mismo precio, lo que el modelo no repite. Lo
 *    que repite en la misma dirección sigue abierto: no paga comisión de salida ni de entrada y
 *    conserva su precio de cierre, así que el hueco del fin de semana también cuenta.
 *  - La comisión se paga sobre lo que de verdad se compra o se vende, en la semana en que se hace:
 *    la de vender lo que no se repite va a la semana nueva. Así una semana liquidada no cambia al
 *    importar la siguiente. Si el peso nuevo pide más o menos de lo que había, solo se opera la
 *    diferencia.
 *  - Los dividendos cuentan: los cobra el largo que tenía la posición antes del día en que el
 *    activo cotiza ya sin él, y los paga el corto.
 */

import { BENCHMARK, DIRECTIONS, INITIAL_CAPITAL, MODELS, OWNER } from './rules.js';
import { addDays, getWeek } from './week.js';

const toPct = (fraction) => fraction * 100;

/** Lo que se mantiene depende del capital y el capital de lo que se mantiene: con pocas vueltas converge de sobra */
const CARRY_ITERATIONS = 6;

/**
 * Rentabilidad de una operación suelta, de un precio de entrada a uno de salida, antes y después
 * de comisiones (en tanto por uno).
 *  - Largo: se compra en la entrada y se vende en la salida.
 *  - Corto: se vende en la entrada y se recompra en la salida; gana lo que el activo baja.
 * @param {'LONG'|'SHORT'} direction
 * @param {number} open
 * @param {number} close
 * @param {number} commissionRate - por operación (0.0025 = 0,25 %)
 * @returns {{ gross: number, net: number }|null} `null` si falta algún precio
 */
export function betReturn(direction, open, close, commissionRate) {
  if (!(open > 0) || !(close > 0)) return null;
  const ratio = close / open;

  if (direction === DIRECTIONS.SHORT) {
    return { gross: 1 - ratio, net: 1 - commissionRate - ratio * (1 + commissionRate) };
  }
  return { gross: ratio - 1, net: (ratio * (1 - commissionRate)) / (1 + commissionRate) - 1 };
}

function parseList(value) {
  try {
    const list = JSON.parse(value);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Barras de un activo en la semana, en orden. Normalmente una por sesión. Cuando de una sesión se
 * ha pedido el detalle (`m`: apertura, máximo y mínimo de cada minuto), van sus minutos y, al
 * final, la sesión entera otra vez: recoge lo que el detalle no haya visto (un día aún a medias).
 *  - `first`: primera barra de su sesión; solo ahí hay apertura y, por tanto, huecos.
 *  - `whole`: resume la sesión entera, así que dentro de ella no se sabe el orden.
 *  - `pending`: aún se puede pedir el detalle por minutos de esa sesión.
 * Si no se guardaron las sesiones, la semana entera cuenta como una sola.
 */
function barsOf(price) {
  const sessions = parseList(price.bars).filter((bar) => bar && bar.o > 0 && bar.h > 0 && bar.l > 0);
  if (sessions.length === 0) {
    return [{ date: null, open: price.open, high: price.high, low: price.low, first: true, whole: true, pending: false }];
  }

  return sessions.flatMap((session) => {
    const date = session.d ?? null;
    const whole = { date, open: session.o, high: session.h, low: session.l, first: true, whole: true, pending: date !== null && !session.mc };
    const minutes = (Array.isArray(session.m) ? session.m : []).filter((minute) => Array.isArray(minute) && minute[0] > 0 && minute[1] > 0 && minute[2] > 0);
    if (minutes.length === 0) return [whole];

    return [
      ...minutes.map(([open, high, low], index) =>
        // La apertura oficial es la de la barra diaria; la del primer minuto puede diferir en céntimos
        index === 0
          ? { date, open: session.o, high: Math.max(high, session.o), low: Math.min(low, session.o), first: true, whole: false, pending: false }
          : { date, open, high, low, first: false, whole: false, pending: false }
      ),
      { ...whole, first: false, pending: false },
    ];
  });
}

/**
 * Recorrido de una apuesta por la semana: cuándo entra lo que hay que comprar y si una orden de
 * salida (el stop o el objetivo) la cierra antes del final.
 *
 * Una orden se ejecuta a su precio; si la sesión abre ya más allá, a esa apertura.
 *
 * De una barra solo se conocen la apertura, el máximo y el mínimo, no el orden en que se dieron.
 * Cuando ese orden importa (el stop y el objetivo en la misma barra, o el objetivo en la barra en
 * la que se entra) se toma lo peor para el modelo: cuenta el stop, y el objetivo no vale en la
 * barra de entrada. Con barras de un día eso sería una suposición grande, así que la sesión se
 * apunta en `unresolved` para pedir su detalle por minutos; con él, la duda queda reducida a que
 * las dos cosas ocurran en el mismo minuto.
 *
 * @param {{ direction: 'LONG'|'SHORT', entryLimit?: number|null, stop?: number|null, target?: number|null }} bet
 * @param {{ open: number, high: number, low: number, bars?: string }} price
 * @param {{ hasCarried?: boolean, hasFresh?: boolean }} [position] - si ya había posición abierta
 *   al empezar la semana y si hay algo que comprar
 * @returns {{ fill: { price: number, date: string|null }|null,
 *   exit: { kind: 'stop'|'target', price: number, date: string|null }|null, unresolved: string[] }}
 */
export function betPath(bet, price, { hasCarried = false, hasFresh = true } = {}) {
  const isShort = bet.direction === DIRECTIONS.SHORT;
  // «En contra» es hacia abajo en un largo y hacia arriba en un corto: ahí están el stop y la
  // entrada límite (se compra más barato o se vende más caro). El objetivo queda «a favor».
  const against = (value, level) => (isShort ? value >= level : value <= level);
  const inFavor = (value, level) => (isShort ? value <= level : value >= level);

  const unresolved = [];
  let fill = null;
  let exit = null;
  let isOpen = hasCarried;
  let enteredMidSession = false;

  for (const bar of barsOf(price)) {
    const worst = isShort ? bar.high : bar.low;
    const best = isShort ? bar.low : bar.high;
    const leave = (kind, at) => {
      exit = { kind, price: at, date: bar.date };
    };
    const gapExit = () => {
      if (bet.stop && against(bar.open, bet.stop)) leave('stop', bar.open);
      else if (bet.target && inFavor(bar.open, bet.target)) leave('target', bar.open);
      return exit !== null;
    };

    if (bar.first) enteredMidSession = false;

    // Lo que ya estaba abierto puede cerrarse en la misma apertura, antes de comprar nada más
    const wasOpen = isOpen;
    if (bar.first && wasOpen && gapExit()) break;

    let enteredInBar = false;
    if (hasFresh && !fill) {
      if (bar.first && (!bet.entryLimit || against(bar.open, bet.entryLimit))) {
        fill = { price: bar.open, date: bar.date };
        if (!wasOpen && gapExit()) break;
      } else if (bet.entryLimit && against(worst, bet.entryLimit)) {
        fill = { price: bet.entryLimit, date: bar.date };
        enteredInBar = true;
        enteredMidSession = true;
      }
    }

    isOpen = wasOpen || fill !== null;
    if (!isOpen) continue;

    const stopReached = Boolean(bet.stop) && against(worst, bet.stop);
    const targetReached = Boolean(bet.target) && inFavor(best, bet.target);
    // El objetivo no vale si no se sabe que llegó después de la entrada
    const targetUnknown = bar.whole ? enteredMidSession : enteredInBar;
    if (bar.pending && targetReached && (stopReached || targetUnknown)) unresolved.push(bar.date);

    if (stopReached) leave('stop', bet.stop);
    else if (targetReached && !targetUnknown) leave('target', bet.target);
    if (exit) break;
  }

  return { fill, exit, unresolved };
}

/**
 * Dividendos que el activo reparte en la semana, por acción. La fecha es la del primer día en que
 * cotiza sin el dividendo: lo cobra quien tenía la posición al cierre de la sesión anterior.
 * @returns {Array<{ date: string, amount: number }>}
 */
function dividendsOf(price) {
  return parseList(price.bars)
    .filter((bar) => bar && bar.d && bar.dv > 0)
    .map((bar) => ({ date: bar.d, amount: bar.dv }));
}

/** Suma de los dividendos con fecha posterior a `after` y hasta `until` incluida (null: sin límite) */
function dividendPerShare(dividends, { after = null, until = null } = {}) {
  return dividends.reduce((sum, { date, amount }) => ((after === null || date > after) && (until === null || date <= until) ? sum + amount : sum), 0);
}

/**
 * Posición de una apuesta durante la semana, hasta su salida (una orden o el cierre) y antes de la
 * comisión de salida.
 * @param {object} bet
 * @param {{ open: number, high: number, low: number, close: number, bars?: string }} price
 * @param {number} allocation - dólares del capital que le tocan por su peso
 * @param {{ direction: string, notional: number, price: number }|null} held - lo que ya se tenía
 *   de este activo al cierre de la semana anterior
 * @param {number} rate - comisión por operación
 */
function openPosition(bet, price, allocation, held, rate) {
  const isShort = bet.direction === DIRECTIONS.SHORT;
  const carried = held && held.direction === bet.direction ? Math.min(held.notional, allocation) : 0;
  const fresh = allocation - carried;
  const { fill, exit, unresolved } = betPath(bet, price, { hasCarried: carried > 0, hasFresh: fresh > allocation * 1e-9 });

  // En un largo la comisión sale de lo asignado (se compra algo menos); en un corto, del capital
  const freshNotional = !fill ? 0 : isShort ? fresh : fresh / (1 + rate);
  const entryFee = !fill ? 0 : isShort ? fresh * rate : fresh - freshNotional;
  // Una orden de entrada que no se ejecuta deja ese dinero sin invertir, sin comisión
  const idle = fill ? 0 : fresh;
  const carriedShares = carried > 0 ? carried / held.price : 0;
  const freshShares = fill ? freshNotional / fill.price : 0;
  const shares = carriedShares + freshShares;
  const invested = carried + freshNotional;
  const base = { ticker: bet.ticker, direction: bet.direction, allocation, carried, idle, fill, unresolved, entryFee };

  if (!(shares > 0)) {
    return { ...base, shares: 0, entry: null, exitPrice: null, exit: null, notional: 0, equity: allocation, gross: 0, grossAtClose: 0, dividend: 0 };
  }

  // Dividendos hasta una fecha: lo que ya se tenía los cobra todos; lo comprado esta semana, solo
  // los de después del día de la compra. Un largo los cobra y un corto los paga.
  const dividends = dividendsOf(price);
  const dividendUntil = (until) =>
    (isShort ? -1 : 1) *
    (carriedShares * dividendPerShare(dividends, { until }) + freshShares * dividendPerShare(dividends, { after: fill?.date ?? null, until }));
  // Quien vende el mismo día en que cotiza sin dividendo lo cobra igual: tenía la posición la víspera
  const dividend = dividendUntil(exit ? exit.date : null);

  // Precio medio: el de la compra en lo nuevo y el cierre anterior en lo que ya se tenía
  const entry = carried > 0 ? invested / shares : fill.price;
  const exitPrice = exit ? exit.price : price.close;
  const notional = shares * exitPrice;
  const fromEntry = (to) => (isShort ? 1 - to / entry : to / entry - 1);

  return {
    ...base,
    shares,
    entry,
    exitPrice,
    exit,
    notional,
    // Largo: lo que valen las acciones más lo que no entró. Corto: lo asignado más lo ganado (o menos lo perdido)
    equity: (isShort ? allocation + invested - notional - entryFee : notional + idle) + dividend,
    gross: fromEntry(exitPrice) + dividend / invested,
    grossAtClose: fromEntry(price.close) + dividendUntil(null) / invested,
    dividend,
  };
}

/**
 * Arranque de la semana: qué parte de lo que había abierto al cierre anterior sigue, porque el
 * modelo la repite, y con cuánto capital se reparte la cartera después de pagar la comisión de lo
 * que se vende.
 * @param {object[]} bets - apuestas de la semana
 * @param {number} capitalBefore - capital al cierre anterior, con lo abierto valorado a ese cierre
 * @param {Map<string, { direction: string, notional: number, price: number }>|null} held - lo que
 *   seguía abierto al cierre de la última semana jugada
 * @param {boolean} canKeep - solo se puede mantener de una semana a la inmediatamente siguiente
 * @param {number} rate
 * @returns {{ capital: number, kept: Map<string, number>, rotationFee: number, totalWeight: number }}
 */
function startWeek(bets, capitalBefore, held, canKeep, rate) {
  const totalWeight = bets.reduce((sum, bet) => sum + bet.weight, 0) || 100;
  const heldValue = held ? [...held.values()].reduce((sum, position) => sum + position.notional, 0) : 0;

  let capital = capitalBefore;
  let kept = new Map();
  for (let round = 0; round < CARRY_ITERATIONS; round += 1) {
    kept = new Map();
    for (const bet of canKeep && held ? bets : []) {
      const before = held.get(bet.ticker);
      if (before && before.direction === bet.direction) kept.set(bet.ticker, Math.min(before.notional, (capital * bet.weight) / totalWeight));
    }
    const keptValue = [...kept.values()].reduce((sum, value) => sum + value, 0);
    capital = capitalBefore - rate * (heldValue - keptValue);
  }

  return { capital, kept, rotationFee: capitalBefore - capital, totalWeight };
}

const NO_PRICE = { open: null, high: null, low: null, close: null };
const NO_RESULT = {
  entry: null,
  exit: null,
  filled: null,
  fillDate: null,
  carriedPct: 0,
  keptPct: 0,
  stopHit: null,
  targetHit: null,
  exitReason: null,
  exitDate: null,
  orderPending: false,
  grossPct: null,
  netPct: null,
  withoutExitPct: null,
  dividendPct: null,
};

const hasOrders = (bet) => Boolean(bet.entryLimit) || Boolean(bet.stop) || Boolean(bet.target);

/**
 * Una respuesta con sus precios y su resultado.
 * @returns {{ view: object, fees: number, kept: Map<string, number>,
 *   held: Map<string, { direction: string, notional: number, price: number }> }}
 *   `held`: lo que sigue abierto al cierre; `kept`: lo que se conserva de la semana anterior, en dólares
 */
function entryView(entry, priceByTicker, { capitalBefore, heldBefore, canKeep, rate }) {
  const { capital, kept, rotationFee, totalWeight } = startWeek(entry.bets, capitalBefore, heldBefore, canKeep, rate);
  const heldNow = canKeep ? heldBefore : null;
  const positions = [];
  let idle = 0;

  const slots = entry.bets.map((bet) => {
    const price = priceByTicker.get(bet.ticker) ?? null;
    const allocation = (capital * bet.weight) / totalWeight;
    if (!price || !(price.open > 0) || !(price.close > 0)) {
      idle += allocation;
      return { bet, price, allocation, position: null };
    }
    const position = openPosition(bet, price, allocation, heldNow?.get(bet.ticker) ?? null, rate);
    positions.push(position);
    return { bet, price, allocation, position };
  });

  // Solo paga comisión de salida lo que se vendió de verdad esta semana: lo que cerró una orden
  const exitFee = (position) => (position.exit ? rate * position.notional : 0);
  const hasResult = positions.length > 0;
  const exitFees = positions.reduce((sum, position) => sum + exitFee(position), 0);
  const capitalAfter = idle + positions.reduce((sum, position) => sum + position.equity, 0) - exitFees;
  const fees = rotationFee + exitFees + positions.reduce((sum, position) => sum + position.entryFee, 0);
  const dividends = positions.reduce((sum, position) => sum + position.dividend, 0);
  const held = new Map();

  const bets = slots.map(({ bet, price, allocation, position }) => {
    if (!position) {
      // Sin precio todavía (la semana no ha empezado) ya se sabe qué parte viene de la semana anterior
      const carriedPct = toPct((kept.get(bet.ticker) ?? 0) / allocation);
      return { ...bet, ...(price ? { open: price.open, high: price.high, low: price.low, close: price.close } : NO_PRICE), ...NO_RESULT, carriedPct };
    }

    const executed = position.shares > 0;
    if (executed && !position.exit) held.set(bet.ticker, { direction: bet.direction, notional: position.notional, price: price.close });
    const final = position.equity - exitFee(position);

    return {
      ...bet,
      open: price.open,
      high: price.high,
      low: price.low,
      close: price.close,
      // Precio medio de entrada: el de la compra, o el cierre anterior en la parte que ya se tenía.
      // null si la orden de entrada no llegó a ejecutarse
      entry: position.entry,
      // Precio de salida: el del stop o el objetivo si se ejecutó; si no, el cierre (sigue abierta)
      exit: position.exitPrice,
      filled: executed,
      fillDate: position.fill?.date ?? null,
      carriedPct: toPct(position.carried / position.allocation),
      // Qué parte conserva el modelo la semana siguiente: se apunta al calcularla
      keptPct: 0,
      stopHit: bet.stop ? position.exit?.kind === 'stop' : null,
      targetHit: bet.target ? position.exit?.kind === 'target' : null,
      exitReason: position.exit?.kind ?? null,
      exitDate: position.exit?.date ?? null,
      // Falta el detalle por minutos de alguna sesión: de momento cuenta el peor orden posible
      orderPending: position.unresolved.length > 0,
      grossPct: executed ? toPct(position.gross) : null,
      netPct: toPct(final / position.allocation - 1),
      // Para juzgar la orden: cómo habría acabado la apuesta al cierre de no haberse ejecutado
      withoutExitPct: position.exit ? toPct(position.grossAtClose) : null,
      // Dividendos cobrados (o pagados, en un corto) sobre el capital de la apuesta; ya van en el resultado
      dividendPct: toPct(position.dividend / position.allocation),
    };
  });

  const gross = positions.reduce((sum, position) => sum + ((position.allocation - position.idle) / capitalBefore) * position.gross, 0);

  return {
    held,
    kept,
    fees: hasResult ? fees : 0,
    // Sesiones de las que hace falta el detalle por minutos para saber qué orden fue antes
    unresolved: positions.flatMap((position) => position.unresolved.map((date) => ({ ticker: position.ticker, date }))),
    view: {
      id: entry.id,
      model: entry.model,
      modelVersion: entry.modelVersion ?? null,
      modelEffort: entry.modelEffort ?? null,
      // Lo que eligió quien lleva la simulación, que puede no coincidir con lo que el modelo dice de sí mismo
      chosenModel: entry.chosenModel ?? null,
      // Lo que el modelo se deja escrito para la semana siguiente
      notes: entry.notes ?? null,
      promptVersion: entry.promptVersion,
      importedAt: entry.importedAt ? new Date(entry.importedAt).toISOString() : null,
      bets,
      hasOrders: entry.bets.some(hasOrders),
      // Sin ningún precio todavía no hay resultado; con alguno, lo que no tiene precio cuenta como sin invertir
      grossPct: hasResult ? toPct(gross) : null,
      netPct: hasResult ? toPct(capitalAfter / capitalBefore - 1) : null,
      capitalBefore,
      // Con lo que sigue abierto valorado a su cierre: aún no se ha vendido
      capitalAfter: hasResult ? capitalAfter : null,
      // Todas las comisiones de la semana, en puntos sobre el capital con el que empezó; dentro van
      // las de vender, al empezar, lo que no repitió de la semana anterior (`rotationPct`)
      feesPct: hasResult ? toPct(fees / capitalBefore) : null,
      rotationPct: hasResult ? toPct(rotationFee / capitalBefore) : null,
      dividendPct: hasResult ? toPct(dividends / capitalBefore) : null,
      // Lo que sumaron o restaron sus órdenes frente a no ponerlas: se calcula al comparar con esa otra partida
      ordersPct: null,
      // Cartera al cierre: es lo que el modelo puede mantener la semana siguiente
      holdings: positions
        .filter((position) => position.shares > 0 && !position.exit)
        .map((position) => ({
          ticker: position.ticker,
          direction: position.direction,
          price: priceByTicker.get(position.ticker).close,
          value: position.notional,
          sharePct: toPct(position.notional / capitalAfter),
        })),
    },
  };
}

/**
 * La partida de un modelo, semana a semana: el capital y lo que deja abierto pasan a la siguiente.
 * @param {string} modelKey
 * @param {object[]} weeks - semanas en orden, con sus respuestas y sus precios
 * @param {((bet: object) => object)|null} [mapBet] - para jugar las mismas apuestas de otra forma
 *   (sin órdenes, por ejemplo) y comparar
 * @returns {{ steps: Array<{ current: object, entry: object, result: object }>, capital: number }}
 *   `capital`: el de la última semana liquidada
 */
function playModel(modelKey, weeks, mapBet = null) {
  const steps = [];
  let capital = INITIAL_CAPITAL;
  let last = null; // última semana liquidada que jugó: lo que dejó abierto y su vista

  for (const current of weeks) {
    const source = current.entries.find((item) => item.model === modelKey);
    if (!source) continue;

    const entry = mapBet ? { ...source, bets: source.bets.map(mapBet) } : source;
    const canKeep = Boolean(last) && isNextWeek(last.week, current.week);
    const result = entryView(entry, current.priceByTicker, { capitalBefore: capital, heldBefore: last?.held ?? null, canKeep, rate: current.round.commissionRate });

    // Lo que conserva de la semana anterior se apunta en ella: es su «se mantiene»
    if (canKeep) {
      for (const bet of last.view.bets) {
        const before = last.held.get(bet.ticker);
        if (before) bet.keptPct = toPct((result.kept.get(bet.ticker) ?? 0) / before.notional);
      }
    }

    steps.push({ current, entry: source, result });

    if (current.settled) {
      // Una ronda liquidada sin ningún precio (activos que dejaron de cotizar) deja el capital como estaba
      capital = result.view.capitalAfter ?? capital;
      result.view.capitalAfter = capital;
      last = { week: current.week, held: result.held, view: result.view };
    }
  }

  return { steps, capital };
}

const withoutOrders = (bet) => ({ ...bet, entryLimit: null, stop: null, target: null });

function emptyStanding(participant) {
  return { ...participant, capital: INITIAL_CAPITAL, weeks: 0, greenWeeks: 0, betsWon: 0, betsTotal: 0, fees: 0, ordersPct: null, live: null };
}

/** Suma una semana a una referencia (el índice o la cartera real): liquidada o provisional */
function addReferenceWeek(standing, fraction, settled) {
  const capitalAfter = standing.capital * (1 + fraction);
  if (settled) {
    standing.capital = capitalAfter;
    standing.weeks += 1;
    if (fraction > 0) standing.greenWeeks += 1;
  } else {
    standing.live = { netPct: toPct(fraction), capital: capitalAfter };
  }
  return capitalAfter;
}

const isNextWeek = (week, other) => Boolean(other) && other.weekStart === addDays(week.weekStart, 7);

/**
 * Vista completa de la simulación a partir de las filas de la base de datos.
 * @param {{ rounds: object[], entries: object[], prices: object[], now: number,
 *   ownerPct?: Record<string, number|null> }} input - `ownerPct`: rendimiento de la cartera real
 *   en cada semana (por su lunes), en %
 * @returns {{ rounds: object[], standings: object[], benchmark: object, owner: object, curve: object[],
 *   intraday: Array<{ roundId: number, ticker: string, date: string }> }}
 *   `rounds` de la más antigua a la más reciente; `standings` de mayor a menor capital; `curve`:
 *   capital de cada participante al inicio y tras cada semana; `intraday`: sesiones cuyo detalle
 *   por minutos hace falta para saber en qué orden se alcanzaron las órdenes de alguna apuesta
 */
export function buildSimulationView({ rounds, entries, prices, now, ownerPct = {} }) {
  const standings = new Map(MODELS.map((model) => [model.key, emptyStanding(model)]));
  const benchmark = emptyStanding({ key: 'benchmark', name: BENCHMARK.name, color: BENCHMARK.color });
  const owner = emptyStanding(OWNER);

  const weeks = [...rounds]
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
    .map((round) => ({ round, week: getWeek(round.weekStart) }))
    .filter(({ week }) => week)
    .map(({ round, week }) => {
      const status = round.settledAt ? 'settled' : now < week.lockAt ? 'open' : now < week.closeAt ? 'running' : 'closing';
      return {
        round,
        week,
        status,
        settled: status === 'settled',
        priceByTicker: new Map(prices.filter((price) => price.roundId === round.id).map((price) => [price.ticker, price])),
        entries: entries.filter((entry) => entry.roundId === round.id).map((entry) => ({ ...entry, bets: parseList(entry.bets) })),
        views: new Map(),
      };
    });

  const intraday = new Map();

  // Cada modelo juega su partida y, al lado, la misma sin ninguna orden: la diferencia es lo que
  // sus stops, objetivos y precios de entrada han sumado o restado
  for (const model of MODELS) {
    const standing = standings.get(model.key);
    const played = playModel(model.key, weeks);
    const bare = playModel(model.key, weeks, withoutOrders);
    const bareNet = new Map(bare.steps.map((step) => [step.entry.id, step.result.view.netPct]));
    let usesOrders = false;
    let settledWithOrders = false;

    for (const { current, entry, result } of played.steps) {
      const { view } = result;
      current.views.set(entry.id, view);
      for (const { ticker, date } of result.unresolved) intraday.set(`${current.round.id}|${ticker}|${date}`, { roundId: current.round.id, ticker, date });

      // Desde la primera orden, las dos partidas ya no llevan la misma cartera: se comparan siempre
      usesOrders ||= view.hasOrders;
      const withoutNet = bareNet.get(entry.id);
      view.ordersPct = usesOrders && view.netPct !== null && Number.isFinite(withoutNet) ? view.netPct - withoutNet : null;

      if (current.settled) {
        standing.capital = view.capitalAfter;
        standing.weeks += 1;
        standing.fees += result.fees;
        settledWithOrders ||= usesOrders;
        if ((view.netPct ?? 0) > 0) standing.greenWeeks += 1;
        // Una orden de entrada que no llegó a ejecutarse no es una apuesta ganada ni perdida
        for (const bet of view.bets.filter((item) => item.filled !== false)) {
          standing.betsTotal += 1;
          if ((bet.netPct ?? 0) > 0) standing.betsWon += 1;
        }
      } else if (view.capitalAfter !== null) {
        standing.live = { netPct: view.netPct, capital: view.capitalAfter };
      }
    }

    // En puntos sobre el capital inicial, como la rentabilidad total
    if (settledWithOrders) standing.ordersPct = toPct((played.capital - bare.capital) / INITIAL_CAPITAL);
  }

  // Entradas de modelos que ya no están en la lista: se enseñan sin capital
  for (const current of weeks) {
    for (const entry of current.entries) {
      if (current.views.has(entry.id)) continue;
      const { view } = entryView(entry, current.priceByTicker, { capitalBefore: INITIAL_CAPITAL, heldBefore: null, canKeep: false, rate: current.round.commissionRate });
      current.views.set(entry.id, { ...view, capitalBefore: undefined, capitalAfter: null, holdings: [] });
    }
  }

  const curve = [{ weekStart: null, number: 0, provisional: false, capital: Object.fromEntries([...MODELS, benchmark, owner].map(({ key }) => [key, INITIAL_CAPITAL])) }];
  const views = [];
  let indexHeld = null;

  for (const current of weeks) {
    const { round, week, status, settled, priceByTicker } = current;

    // El índice es un participante que siempre repite: entre semanas seguidas no vende
    const indexPrice = priceByTicker.get(BENCHMARK.ticker) ?? null;
    const indexKept = Boolean(indexPrice && indexHeld && isNextWeek(indexHeld.week, week));
    const indexEntry = indexKept ? indexHeld.close : indexPrice?.open;
    const indexMove = indexPrice ? betReturn(DIRECTIONS.LONG, indexEntry, indexPrice.close, 0) : null;
    // Con sus dividendos: todos si ya lo tenía; si entra esta semana, los de después del primer día
    const indexReturn = indexMove
      ? { gross: indexMove.gross + dividendPerShare(dividendsOf(indexPrice), { after: indexKept ? null : week.firstSession }) / indexEntry }
      : null;
    if (indexReturn) {
      addReferenceWeek(benchmark, indexReturn.gross, settled);
      if (settled) indexHeld = { week, close: indexPrice.close };
    }

    const ownerWeek = ownerPct[week.weekStart];
    const hasOwner = Number.isFinite(ownerWeek);
    if (hasOwner) addReferenceWeek(owner, ownerWeek / 100, settled);

    if (settled) {
      // Quien no jugó esa semana sigue con lo que tenía
      const capital = { ...curve[curve.length - 1].capital, benchmark: benchmark.capital, owner: owner.capital };
      for (const entry of current.entries) {
        const after = current.views.get(entry.id).capitalAfter;
        if (Number.isFinite(after)) capital[entry.model] = after;
      }
      curve.push({ weekStart: week.weekStart, number: views.length + 1, provisional: false, capital });
    }

    views.push({
      id: round.id,
      number: views.length + 1,
      weekStart: week.weekStart,
      firstSession: week.firstSession,
      lastSession: week.lastSession,
      sessions: week.sessions.length,
      lockAt: new Date(week.lockAt).toISOString(),
      closeAt: new Date(week.closeAt).toISOString(),
      status,
      commissionRate: round.commissionRate,
      benchmark: indexPrice
        ? { ticker: BENCHMARK.ticker, open: indexPrice.open, high: indexPrice.high, low: indexPrice.low, close: indexPrice.close, entry: indexEntry, pct: indexReturn ? toPct(indexReturn.gross) : null }
        : null,
      owner: hasOwner ? { pct: ownerWeek } : null,
      entries: current.entries.map((entry) => current.views.get(entry.id)),
    });
  }

  // Semana sin liquidar con resultados: un último punto provisional
  const everyone = [...standings.values(), benchmark, owner];
  const liveRound = views.findLast((view) => view.status === 'running' || view.status === 'closing');
  if (liveRound && everyone.some((standing) => standing.live)) {
    curve.push({
      weekStart: liveRound.weekStart,
      number: liveRound.number,
      provisional: true,
      capital: Object.fromEntries(everyone.map((standing) => [standing.key, standing.live?.capital ?? standing.capital])),
    });
  }

  // Las comisiones, como la rentabilidad total: en puntos sobre el capital inicial
  const withTotals = (standing) => ({ ...standing, totalPct: toPct(standing.capital / INITIAL_CAPITAL - 1), feesPct: toPct(standing.fees / INITIAL_CAPITAL) });

  return {
    rounds: views,
    standings: [...standings.values()].map(withTotals).sort((a, b) => b.capital - a.capital),
    benchmark: withTotals(benchmark),
    owner: withTotals(owner),
    curve,
    intraday: [...intraday.values()],
  };
}
