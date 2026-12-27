/**
 * Cálculo de resultados de «Simulación IA». Todo es derivado: en la base de datos solo hay
 * apuestas y precios, y de ahí salen los porcentajes, el capital de cada modelo y la clasificación.
 *
 * Cada modelo lleva una cartera que pasa de una semana a la siguiente:
 *  - Lo nuevo se compra en la apertura de la primera sesión de la semana o, si el modelo fijó un
 *    precio de entrada, cuando el mercado llega a él. Si no llega, ese dinero no se invierte.
 *  - El stop y el objetivo son órdenes: cuando el precio alcanza uno, la posición se vende ahí y
 *    ese dinero queda sin invertir hasta la semana siguiente.
 *  - Al cierre de la última sesión se vende lo que el modelo no repite la semana siguiente. Lo que
 *    repite, en la misma dirección, sigue abierto: no paga comisión de salida ni de entrada y se
 *    queda con su precio de cierre, así que el hueco del fin de semana también cuenta.
 *  - La comisión se paga sobre lo que de verdad se compra o se vende. Si el peso nuevo pide más o
 *    menos de lo que ya había, solo se opera la diferencia.
 *
 * Mientras la respuesta de la semana siguiente no está importada, la semana se calcula como si se
 * vendiera todo al cierre; al importarla se devuelve la comisión de lo que se mantiene.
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
  const shares = (carried > 0 ? carried / held.price : 0) + (fill ? freshNotional / fill.price : 0);
  const invested = carried + freshNotional;
  const base = { ticker: bet.ticker, direction: bet.direction, allocation, carried, idle, fill, unresolved };

  if (!(shares > 0)) {
    return { ...base, shares: 0, entry: null, exitPrice: null, exit: null, notional: 0, equity: allocation, gross: 0, grossAtClose: 0 };
  }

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
    equity: isShort ? allocation + invested - notional - entryFee : notional + idle,
    gross: fromEntry(exitPrice),
    grossAtClose: fromEntry(price.close),
  };
}

/**
 * Cierre de la semana: qué parte de cada posición sigue abierta porque el modelo la repite y con
 * cuánto capital queda después de pagar la comisión de lo que sí se vende.
 * @param {object[]} positions - de openPosition
 * @param {number} idle - dinero que no llegó a invertirse (activos sin precio)
 * @param {object[]|null} nextBets - apuestas de la semana siguiente; null si no hay o no es la siguiente
 * @param {number} rate
 */
function closeWeek(positions, idle, nextBets, rate) {
  const marked = idle + positions.reduce((sum, position) => sum + position.equity, 0);
  const totalWeight = (nextBets ?? []).reduce((sum, bet) => sum + bet.weight, 0) || 100;
  const wanted = new Map((nextBets ?? []).map((bet) => [bet.ticker, { direction: bet.direction, share: bet.weight / totalWeight }]));

  let capital = marked;
  let kept = positions.map(() => 0);
  for (let round = 0; round < CARRY_ITERATIONS; round += 1) {
    kept = positions.map((position) => {
      const next = wanted.get(position.ticker);
      // Lo que cerró el stop o el objetivo ya está vendido: no hay nada que mantener
      return next && !position.exit && next.direction === position.direction ? Math.min(position.notional, capital * next.share) : 0;
    });
    capital = marked - rate * positions.reduce((sum, position, index) => sum + position.notional - kept[index], 0);
  }

  return { marked, capital, kept };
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
};

/**
 * Una respuesta con sus precios y su resultado.
 * @returns {{ view: object, held: Map<string, { direction: string, notional: number, price: number }> }}
 *   `held`: lo que sigue abierto para la semana siguiente
 */
function entryView(entry, priceByTicker, { capitalBefore, heldBefore, nextBets, rate }) {
  const totalWeight = entry.bets.reduce((sum, bet) => sum + bet.weight, 0) || 100;
  const positions = [];
  let idle = 0;

  const slots = entry.bets.map((bet) => {
    const price = priceByTicker.get(bet.ticker) ?? null;
    const allocation = (capitalBefore * bet.weight) / totalWeight;
    if (!price || !(price.open > 0) || !(price.close > 0)) {
      idle += allocation;
      return { bet, price, position: null };
    }
    const position = openPosition(bet, price, allocation, heldBefore?.get(bet.ticker) ?? null, rate);
    positions.push(position);
    return { bet, price, position };
  });

  const { marked, capital, kept } = closeWeek(positions, idle, nextBets, rate);
  const keptOf = new Map(positions.map((position, index) => [position, kept[index]]));
  const held = new Map();

  const bets = slots.map(({ bet, price, position }) => {
    if (!position) {
      // Sin precio todavía (la semana no ha empezado) ya se sabe qué parte viene de la semana anterior
      const before = heldBefore?.get(bet.ticker);
      const allocation = (capitalBefore * bet.weight) / totalWeight;
      const carriedPct = before && before.direction === bet.direction ? toPct(Math.min(before.notional, allocation) / allocation) : 0;
      return { ...bet, ...(price ? { open: price.open, high: price.high, low: price.low, close: price.close } : NO_PRICE), ...NO_RESULT, carriedPct };
    }

    const keptNotional = keptOf.get(position);
    if (keptNotional > 0) held.set(bet.ticker, { direction: bet.direction, notional: keptNotional, price: price.close });
    const final = position.equity - rate * (position.notional - keptNotional);
    const executed = position.shares > 0;

    return {
      ...bet,
      open: price.open,
      high: price.high,
      low: price.low,
      close: price.close,
      // Precio medio de entrada: el de la compra, o el cierre anterior en la parte que ya se tenía.
      // null si la orden de entrada no llegó a ejecutarse
      entry: position.entry,
      // Precio de salida: el del stop o el objetivo si se ejecutó; si no, el cierre (aunque siga abierta)
      exit: position.exitPrice,
      filled: executed,
      fillDate: position.fill?.date ?? null,
      carriedPct: toPct(position.carried / position.allocation),
      keptPct: position.notional > 0 ? toPct(keptNotional / position.notional) : 0,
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
    };
  });

  const hasResult = positions.length > 0;
  const gross = positions.reduce((sum, position) => sum + ((position.allocation - position.idle) / capitalBefore) * position.gross, 0);

  return {
    held,
    // Sesiones de las que hace falta el detalle por minutos para saber qué orden fue antes
    unresolved: positions.flatMap((position) => position.unresolved.map((date) => ({ ticker: position.ticker, date }))),
    view: {
      id: entry.id,
      model: entry.model,
      modelVersion: entry.modelVersion ?? null,
      modelEffort: entry.modelEffort ?? null,
      promptVersion: entry.promptVersion,
      importedAt: entry.importedAt ? new Date(entry.importedAt).toISOString() : null,
      bets,
      // Sin ningún precio todavía no hay resultado; con alguno, lo que no tiene precio cuenta como sin invertir
      grossPct: hasResult ? toPct(gross) : null,
      netPct: hasResult ? toPct(capital / capitalBefore - 1) : null,
      capitalBefore,
      capitalAfter: hasResult ? capital : null,
      // Cartera al cierre, antes de vender nada: es lo que el modelo puede mantener la semana siguiente
      markedCapital: hasResult ? marked : null,
      holdings: positions
        .filter((position) => position.shares > 0 && !position.exit)
        .map((position) => ({
          ticker: position.ticker,
          direction: position.direction,
          price: priceByTicker.get(position.ticker).close,
          value: position.notional,
          sharePct: toPct(position.notional / marked),
        })),
    },
  };
}

function emptyStanding(participant) {
  return { ...participant, capital: INITIAL_CAPITAL, weeks: 0, greenWeeks: 0, betsWon: 0, betsTotal: 0, live: null };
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

  // Cada modelo, semana a semana: el capital y lo que deja abierto pasan a la siguiente
  for (const model of MODELS) {
    const standing = standings.get(model.key);
    let held = null;

    weeks.forEach((current, index) => {
      const entry = current.entries.find((item) => item.model === model.key);
      if (!entry) return;

      const next = weeks[index + 1];
      const nextEntry = current.settled && isNextWeek(current.week, next?.week) ? next.entries.find((item) => item.model === model.key) : null;
      const result = entryView(entry, current.priceByTicker, {
        capitalBefore: standing.capital,
        heldBefore: held && isNextWeek(held.week, current.week) ? held.positions : null,
        nextBets: nextEntry?.bets ?? null,
        rate: current.round.commissionRate,
      });
      current.views.set(entry.id, result.view);
      for (const { ticker, date } of result.unresolved) intraday.set(`${current.round.id}|${ticker}|${date}`, { roundId: current.round.id, ticker, date });

      if (current.settled) {
        // Una ronda liquidada sin ningún precio (activos que dejaron de cotizar) deja el capital como estaba
        standing.capital = result.view.capitalAfter ?? standing.capital;
        result.view.capitalAfter = standing.capital;
        standing.weeks += 1;
        if ((result.view.netPct ?? 0) > 0) standing.greenWeeks += 1;
        // Una orden de entrada que no llegó a ejecutarse no es una apuesta ganada ni perdida
        for (const bet of result.view.bets.filter((item) => item.filled !== false)) {
          standing.betsTotal += 1;
          if ((bet.netPct ?? 0) > 0) standing.betsWon += 1;
        }
        held = { week: current.week, positions: result.held };
      } else if (result.view.capitalAfter !== null) {
        standing.live = { netPct: result.view.netPct, capital: result.view.capitalAfter };
      }
    });
  }

  // Entradas de modelos que ya no están en la lista: se enseñan sin capital
  for (const current of weeks) {
    for (const entry of current.entries) {
      if (current.views.has(entry.id)) continue;
      const { view } = entryView(entry, current.priceByTicker, { capitalBefore: INITIAL_CAPITAL, heldBefore: null, nextBets: null, rate: current.round.commissionRate });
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
    const indexEntry = indexPrice && indexHeld && isNextWeek(indexHeld.week, week) ? indexHeld.close : indexPrice?.open;
    const indexReturn = indexPrice ? betReturn(DIRECTIONS.LONG, indexEntry, indexPrice.close, 0) : null;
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

  const withTotals = (standing) => ({ ...standing, totalPct: toPct(standing.capital / INITIAL_CAPITAL - 1) });

  return {
    rounds: views,
    standings: [...standings.values()].map(withTotals).sort((a, b) => b.capital - a.capital),
    benchmark: withTotals(benchmark),
    owner: withTotals(owner),
    curve,
    intraday: [...intraday.values()],
  };
}
