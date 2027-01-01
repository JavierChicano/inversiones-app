import { describe, expect, test } from 'bun:test';
import { isInFavor, trackScale } from '@/components/simulation/priceTrack';
import { parseModelResponse } from '@/lib/simulation/importResponse';
import { buildHistoryCsv, buildPrompt } from '@/lib/simulation/prompt';
import { ownerPeriods, ownerWeeklyPct } from '@/lib/simulation/owner';
import { betPath, betReturn, buildSimulationView } from '@/lib/simulation/results';
import { addDays, getPhase, getWeek, mondayOf } from '@/lib/simulation/week';

const at = (iso) => Date.parse(iso);

describe('semana de bolsa', () => {
  test('una semana normal va de la apertura del lunes al cierre del viernes', () => {
    const week = getWeek('2026-12-14');
    expect(week.sessions).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
    expect(new Date(week.lockAt).toISOString()).toBe('2026-12-14T14:30:00.000Z');
    expect(new Date(week.closeAt).toISOString()).toBe('2026-12-18T21:00:00.000Z');
  });

  test('con festivo cuentan la primera y la última sesión que sí hay, y el cierre adelantado', () => {
    // Navidad de 2026 cae en viernes y la víspera se cierra a las 13:00 de Nueva York
    const christmas = getWeek('2026-12-21');
    expect(christmas.lastSession).toBe('2026-12-24');
    expect(new Date(christmas.closeAt).toISOString()).toBe('2026-12-24T18:00:00.000Z');

    // Año Nuevo de 2027 cae en viernes
    expect(getWeek('2026-12-28').lastSession).toBe('2026-12-31');

    // Lunes festivo (Martin Luther King): se entra el martes
    const mlk = getWeek('2027-01-18');
    expect(mlk.firstSession).toBe('2027-01-19');
    expect(new Date(mlk.lockAt).toISOString()).toBe('2027-01-19T14:30:00.000Z');
  });

  test('en verano la apertura es una hora antes en UTC', () => {
    expect(new Date(getWeek('2027-07-12').lockAt).toISOString()).toBe('2027-07-12T13:30:00.000Z');
  });

  test('solo un lunes identifica una semana', () => {
    expect(getWeek('2026-12-15')).toBeNull();
    expect(getWeek('lunes')).toBeNull();
    expect(mondayOf('2026-12-20')).toBe('2026-12-14'); // domingo
    expect(mondayOf('2026-12-21')).toBe('2026-12-21');
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
  });

  test('la ventana se abre al cierre de una semana y se cierra con la apertura de la siguiente', () => {
    const phase = (iso) => {
      const { type, week } = getPhase(at(iso));
      return `${type} ${week.weekStart}`;
    };

    expect(phase('2026-12-26T12:00:00Z')).toBe('open 2026-12-28'); // sábado
    expect(phase('2026-12-28T14:29:59Z')).toBe('open 2026-12-28'); // lunes, un segundo antes de abrir
    expect(phase('2026-12-28T14:30:00Z')).toBe('running 2026-12-28');
    expect(phase('2026-12-31T20:59:59Z')).toBe('running 2026-12-28');
    expect(phase('2026-12-31T21:00:00Z')).toBe('open 2027-01-04'); // cierre del jueves: el viernes es festivo
    expect(phase('2027-01-03T23:00:00Z')).toBe('open 2027-01-04'); // domingo
  });
});

const VALID = {
  modelo: 'Modelo de prueba 1.0',
  apuestas: [
    { ticker: 'NVDA', direccion: 'LARGO', peso: 60, conviccion: 7, objetivo: 195, stop: 176, tesis: 'Resultados el miércoles.' },
    { ticker: 'TSLA', direccion: 'CORTO', peso: 40, conviccion: 5, objetivo: 380, stop: 410, tesis: 'Entregas flojas.' },
  ],
};

describe('parseModelResponse', () => {
  test('lee el JSON dentro de un bloque de código, con texto alrededor', () => {
    const text = `Aquí tienes mi respuesta:\n\n\`\`\`json\n${JSON.stringify(VALID, null, 2)}\n\`\`\`\n\nSuerte.`;
    const result = parseModelResponse(text);

    expect(result.ok).toBe(true);
    expect(result.data.modelVersion).toBe('Modelo de prueba 1.0');
    expect(result.data.modelEffort).toBeNull();
    expect(result.data.bets).toEqual([
      { ticker: 'NVDA', direction: 'LONG', weight: 60, conviction: 7, entryLimit: null, target: 195, stop: 176, thesis: 'Resultados el miércoles.' },
      { ticker: 'TSLA', direction: 'SHORT', weight: 40, conviction: 5, entryLimit: null, target: 380, stop: 410, thesis: 'Entregas flojas.' },
    ]);
  });

  test('tolera lo que no cambia el sentido: minúsculas, comas decimales, símbolos y precios vacíos', () => {
    const result = parseModelResponse(
      JSON.stringify({
        apuestas: [
          { ticker: ' brk-b ', direccion: 'long', peso: '33,4 %', conviccion: '6', objetivo: '$520.5', stop: null, tesis: 'a' },
          { ticker: '$spy', direccion: 'Corto', peso: 66.6, conviccion: 3, tesis: 'b' },
        ],
      })
    );

    expect(result.ok).toBe(true);
    expect(result.data.modelVersion).toBeNull();
    expect(result.data.bets[0]).toMatchObject({ ticker: 'BRK.B', direction: 'LONG', weight: 33.4, conviction: 6, target: 520.5, stop: null });
    expect(result.data.bets[1]).toMatchObject({ ticker: 'SPY', direction: 'SHORT', weight: 66.6, target: null, stop: null });
  });

  test('sin JSON, o sin la lista de apuestas, lo dice claro', () => {
    expect(parseModelResponse('').errors).toEqual(['Pega la respuesta del modelo.']);
    expect(parseModelResponse('Compraría NVDA esta semana').errors[0]).toContain('No encuentro un JSON válido');
    expect(parseModelResponse('{"modelo":"x"}').errors).toEqual(['Falta la lista «apuestas».']);
    expect(parseModelResponse('x'.repeat(60_001)).errors[0]).toContain('demasiado larga');
  });

  test('devuelve todos los fallos de una vez', () => {
    const result = parseModelResponse(
      JSON.stringify({
        apuestas: [
          { ticker: 'BTC/USD/X1', direccion: 'ARRIBA', peso: 0, conviccion: 11, objetivo: -3, stop: 'abc', tesis: '' },
          { ticker: 'AAPL', direccion: 'LARGO', peso: 50, conviccion: 5, objetivo: 100, stop: 120, tesis: 'ok' },
        ],
      })
    );

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(8);
    expect(result.errors.join('\n')).toContain('«ticker» no es un símbolo');
    expect(result.errors.join('\n')).toContain('«direccion» debe ser LARGO o CORTO');
    expect(result.errors.join('\n')).toContain('«peso» debe ser');
    expect(result.errors.join('\n')).toContain('«conviccion» debe ser un entero');
    expect(result.errors.join('\n')).toContain('«objetivo» debe ser');
    expect(result.errors.join('\n')).toContain('«stop» debe ser');
    expect(result.errors.join('\n')).toContain('falta la «tesis»');
    expect(result.errors.join('\n')).toContain('AAPL: en un LARGO el objetivo debe quedar por encima del stop');
  });

  test('la entrada es opcional y los tres precios deben ir en orden', () => {
    const withPrices = (extra) => parseModelResponse(JSON.stringify({ apuestas: [{ ticker: 'AAPL', direccion: 'LARGO', peso: 100, conviccion: 5, tesis: 't', ...extra }] }));

    expect(withPrices({ entrada: 250.5, objetivo: 270, stop: 240 }).data.bets[0]).toMatchObject({ entryLimit: 250.5, target: 270, stop: 240 });
    expect(withPrices({ entrada: null }).data.bets[0].entryLimit).toBeNull();
    expect(withPrices({}).data.bets[0].entryLimit).toBeNull();
    expect(withPrices({ direccion: 'CORTO', entrada: 250, objetivo: 240, stop: 260 }).ok).toBe(true);

    expect(withPrices({ entrada: 230, stop: 240 }).errors).toEqual(['AAPL: en un LARGO la entrada debe quedar por encima del stop.']);
    expect(withPrices({ entrada: 280, objetivo: 270 }).errors).toEqual(['AAPL: en un LARGO el objetivo debe quedar por encima de la entrada.']);
    expect(withPrices({ direccion: 'CORTO', entrada: 250, objetivo: 260, stop: 240 }).errors).toEqual([
      'AAPL: en un CORTO el objetivo debe quedar por debajo del stop.',
      'AAPL: en un CORTO la entrada debe quedar por debajo del stop.',
      'AAPL: en un CORTO el objetivo debe quedar por debajo de la entrada.',
    ]);
    expect(withPrices({ entrada: 'barato' }).errors).toEqual(['AAPL: «entrada» debe ser un precio en dólares o null.']);
  });

  test('pesos que no suman 100, activos repetidos y número de apuestas', () => {
    const bet = (ticker, peso) => ({ ticker, direccion: 'LARGO', peso, conviccion: 5, tesis: 't' });
    const errors = (apuestas) => parseModelResponse(JSON.stringify({ apuestas })).errors;

    expect(errors([bet('AAPL', 50), bet('MSFT', 40)])).toEqual(['Los pesos suman 90 y deben sumar 100.']);
    expect(errors([bet('AAPL', 50), bet('AAPL', 50)])[0]).toContain('Activo repetido: AAPL');
    expect(errors([])).toEqual(['La lista «apuestas» está vacía: debe haber al menos una.']);

    // El modelo elige cuántos activos quiere: ocho valen igual que uno
    const eight = parseModelResponse(JSON.stringify({ apuestas: 'ABCDEFGH'.split('').map((ticker) => bet(ticker, 12.5)) }));
    expect(eight.ok).toBe(true);
    expect(eight.data.bets).toHaveLength(8);
    expect(eight.data.bets[7]).toMatchObject({ ticker: 'H', weight: 12.5 });

    // Solo hay un tope técnico, muy por encima de lo razonable
    const tickerOf = (index) => `A${String.fromCharCode(65 + Math.floor(index / 26))}${String.fromCharCode(65 + (index % 26))}`;
    expect(parseModelResponse(JSON.stringify({ apuestas: Array.from({ length: 50 }, (_, index) => bet(tickerOf(index), 2)) })).ok).toBe(true);
    expect(errors(Array.from({ length: 51 }, (_, index) => bet(tickerOf(index), 1)))[0]).toBe('Hay 51 apuestas y la app admite 50 como máximo.');
    // Tres tercios redondeados entran en el margen
    expect(parseModelResponse(JSON.stringify({ apuestas: [bet('A', 33.33), bet('B', 33.33), bet('C', 33.33)] })).ok).toBe(true);
  });
});

describe('resultado de una apuesta', () => {
  test('largo y corto, antes y después de comisiones', () => {
    const long = betReturn('LONG', 100, 110, 0.0025);
    expect(long.gross).toBeCloseTo(0.1, 10);
    expect(long.net).toBeCloseTo((110 * 0.9975) / (100 * 1.0025) - 1, 10);

    const short = betReturn('SHORT', 100, 90, 0.0025);
    expect(short.gross).toBeCloseTo(0.1, 10);
    expect(short.net).toBeCloseTo((100 * 0.9975 - 90 * 1.0025) / 100, 10);

    // Sin movimiento se pierden las dos comisiones
    expect(betReturn('LONG', 50, 50, 0.0025).net).toBeLessThan(0);
    expect(betReturn('SHORT', 50, 50, 0.0025).net).toBeCloseTo(-0.005, 10);
    expect(betReturn('LONG', 0, 50, 0.0025)).toBeNull();
  });

});

const bets = (list) => JSON.stringify(list.map(([ticker, direction, weight, target = null, stop = null, entryLimit = null]) => ({ ticker, direction, weight, conviction: 6, entryLimit, target, stop, thesis: `Tesis de ${ticker}, con coma` })));
const price = (roundId, ticker, open, high, low, close) => ({ roundId, ticker, open, high, low, close, bars: '[]' });
/** Precio de la primera ronda, para los bloques que usan `price` con otro significado */
const price3 = (ticker, open, high, low, close) => price(1, ticker, open, high, low, close);

/** Dos semanas liquidadas y una tercera en curso */
function sampleRows() {
  return {
    now: at('2026-12-29T18:00:00Z'), // martes de la tercera semana
    rounds: [
      { id: 1, weekStart: '2026-12-14', commissionRate: 0, settledAt: new Date('2026-12-18T21:30:00Z') },
      { id: 2, weekStart: '2026-12-21', commissionRate: 0, settledAt: new Date('2026-12-24T18:30:00Z') },
      { id: 3, weekStart: '2026-12-28', commissionRate: 0, settledAt: null },
    ],
    entries: [
      { id: 1, roundId: 1, model: 'claude', modelVersion: 'Claude X', modelEffort: 'alto', promptVersion: 'v1', bets: bets([['AAA', 'LONG', 50, 125, 95], ['BBB', 'SHORT', 50]]), importedAt: new Date('2026-12-13T10:00:00Z') },
      { id: 2, roundId: 1, model: 'grok', modelVersion: null, promptVersion: 'v1', bets: bets([['AAA', 'SHORT', 100]]), importedAt: new Date('2026-12-13T10:05:00Z') },
      { id: 3, roundId: 2, model: 'claude', modelVersion: 'Claude X', promptVersion: 'v1', bets: bets([['CCC', 'LONG', 100]]), importedAt: new Date('2026-12-20T10:00:00Z') },
      { id: 4, roundId: 3, model: 'claude', modelVersion: 'Claude X', promptVersion: 'v1', bets: bets([['AAA', 'LONG', 100]]), importedAt: new Date('2026-12-27T10:00:00Z') },
    ],
    prices: [
      price(1, 'AAA', 100, 121, 98, 110), // +10 %
      price(1, 'BBB', 50, 51, 44, 45), // corto: +10 %
      price(1, 'SPY', 700, 712, 690, 707), // +1 %
      price(2, 'CCC', 20, 20.5, 17, 18), // −10 %
      price(2, 'SPY', 707, 720, 705, 714.07), // +1 %
      price(3, 'AAA', 110, 118, 109, 115.5), // +5 % provisional
      price(3, 'SPY', 716, 718, 700, 706.9293), // −1 % provisional desde el cierre anterior: el índice no se vende entre semanas
    ],
  };
}

describe('buildSimulationView', () => {
  test('el capital de cada modelo arrastra sus semanas liquidadas', () => {
    const view = buildSimulationView(sampleRows());
    const standing = (key) => view.standings.find((item) => item.key === key);

    // Claude: 1.000 → +10 % → 1.100 → −10 % → 990
    expect(standing('claude').capital).toBeCloseTo(990, 6);
    expect(standing('claude').totalPct).toBeCloseTo(-1, 6);
    expect(standing('claude')).toMatchObject({ weeks: 2, greenWeeks: 1, betsWon: 2, betsTotal: 3 });
    // La semana en curso no cuenta todavía; se enseña aparte como provisional
    expect(standing('claude').live.netPct).toBeCloseTo(5, 6);
    expect(standing('claude').live.capital).toBeCloseTo(1039.5, 6);

    // Grok: corto en algo que subió un 10 %, y la segunda semana no jugó
    expect(standing('grok').capital).toBeCloseTo(900, 6);
    expect(standing('grok')).toMatchObject({ weeks: 1, greenWeeks: 0, betsWon: 0, betsTotal: 1, live: null });

    // Quien no ha jugado sigue con el capital inicial
    expect(standing('chatgpt')).toMatchObject({ capital: 1000, weeks: 0, totalPct: 0 });

    // De mayor a menor capital
    expect(view.standings.map((item) => item.key)).toEqual(['chatgpt', 'gemini', 'claude', 'grok']);

    // Referencia: +1 % dos semanas
    expect(view.benchmark.capital).toBeCloseTo(1020.1, 6);
    expect(view.benchmark.live.netPct).toBeCloseTo(-1, 6);
  });

  test('cada ronda lleva su estado, sus precios y el resultado de cada apuesta', () => {
    const view = buildSimulationView(sampleRows());
    expect(view.rounds.map((round) => `${round.number} ${round.weekStart} ${round.status}`)).toEqual([
      '1 2026-12-14 settled',
      '2 2026-12-21 settled',
      '3 2026-12-28 running',
    ]);

    const [first] = view.rounds;
    expect(first.benchmark).toMatchObject({ ticker: 'SPY', open: 700, close: 707 });
    expect(first.benchmark.pct).toBeCloseTo(1, 6);

    const claude = first.entries.find((entry) => entry.model === 'claude');
    expect(claude.netPct).toBeCloseTo(10, 6);
    expect(claude.capitalBefore).toBe(1000);
    expect(claude.capitalAfter).toBeCloseTo(1100, 6);
    expect(claude.bets[0]).toMatchObject({ ticker: 'AAA', open: 100, high: 121, low: 98, close: 110, entry: 100, exit: 110, filled: true, targetHit: false, stopHit: false, exitReason: null });
    expect(claude.bets[1]).toMatchObject({ ticker: 'BBB', targetHit: null, stopHit: null });
    expect(claude.bets[1].netPct).toBeCloseTo(10, 6);
  });

  test('una ronda sin empezar no tiene resultado; una cerrada sin liquidar está «cerrando»', () => {
    const rows = sampleRows();
    const open = buildSimulationView({ ...rows, prices: rows.prices.filter((item) => item.roundId !== 3), now: at('2026-12-27T12:00:00Z') });
    const round = open.rounds[2];
    expect(round.status).toBe('open');
    expect(round.benchmark).toBeNull();
    expect(round.entries[0]).toMatchObject({ netPct: null, capitalAfter: null });
    expect(round.entries[0].bets[0]).toMatchObject({ open: null, close: null, netPct: null, targetHit: null });

    expect(buildSimulationView({ ...rows, now: at('2027-01-02T12:00:00Z') }).rounds[2].status).toBe('closing');
  });

  test('un activo sin precio cuenta como parte sin invertir', () => {
    const view = buildSimulationView({
      now: at('2026-12-20T12:00:00Z'),
      rounds: [{ id: 1, weekStart: '2026-12-14', commissionRate: 0, settledAt: new Date('2026-12-18T21:30:00Z') }],
      entries: [{ id: 1, roundId: 1, model: 'gemini', promptVersion: 'v1', bets: bets([['AAA', 'LONG', 50], ['ZZZ', 'LONG', 50]]), importedAt: new Date() }],
      prices: [price(1, 'AAA', 100, 110, 100, 110)],
    });

    expect(view.rounds[0].entries[0].netPct).toBeCloseTo(5, 6);
    expect(view.rounds[0].entries[0].bets[1]).toMatchObject({ ticker: 'ZZZ', open: null, netPct: null });
  });
});

const RATE = 0.0025;
const bars = (list) => JSON.stringify(list.map(([d, o, h, l, c]) => ({ d, o, h, l, c })));
const settledRound = (id, weekStart) => ({ id, weekStart, commissionRate: RATE, settledAt: new Date(`${addDays(weekStart, 4)}T21:30:00Z`) });
const entryOf = (id, roundId, model, list) => ({ id, roundId, model, promptVersion: 'v2', bets: bets(list), importedAt: new Date() });

describe('stop ejecutado', () => {
  const week = [
    ['2026-12-14', 100, 101, 96, 97],
    ['2026-12-15', 97, 98, 93, 94],
    ['2026-12-16', 94, 112, 94, 110],
  ];

  test('se vende en la primera sesión que lo alcanza, al precio del stop o a la apertura si hay hueco', () => {
    const price = { open: 100, high: 112, low: 93, close: 110, bars: bars(week) };
    const stopOf = (bet, at = price) => betPath(bet, at).exit;
    expect(stopOf({ direction: 'LONG', stop: 95 })).toEqual({ kind: 'stop', price: 95, date: '2026-12-15' });
    // Abre ya por debajo: no se puede vender al precio del stop
    const gap = { open: 100, high: 101, low: 93, close: 94, bars: bars([['2026-12-14', 100, 101, 99, 100], ['2026-12-15', 94, 95, 93, 94]]) };
    expect(stopOf({ direction: 'LONG', stop: 97 }, gap)).toEqual({ kind: 'stop', price: 94, date: '2026-12-15' });
    expect(stopOf({ direction: 'LONG', stop: 92 })).toBeNull();
    expect(stopOf({ direction: 'LONG', stop: null })).toBeNull();
    expect(stopOf({ direction: 'SHORT', stop: 105 })).toEqual({ kind: 'stop', price: 105, date: '2026-12-16' });
    // Sin sesiones guardadas, la semana entera cuenta como una
    expect(stopOf({ direction: 'LONG', stop: 95 }, { open: 100, high: 112, low: 93, close: 110, bars: '[]' })).toEqual({ kind: 'stop', price: 95, date: null });
  });

  test('cuenta como vendida al precio del stop, aunque después el activo se recupere', () => {
    const view = buildSimulationView({
      now: at('2026-12-20T12:00:00Z'),
      rounds: [settledRound(1, '2026-12-14')],
      entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 60, 120, 95], ['BBB', 'SHORT', 40, 40, 52]])],
      prices: [
        { roundId: 1, ticker: 'AAA', open: 100, high: 112, low: 93, close: 110, bars: bars(week) },
        { roundId: 1, ticker: 'BBB', open: 50, high: 51, low: 44, close: 45, bars: '[]' },
      ],
    });

    const [entry] = view.rounds[0].entries;
    const [stopped, short] = entry.bets;
    expect(stopped).toMatchObject({ stopHit: true, exitReason: 'stop', exitDate: '2026-12-15', exit: 95, close: 110, entry: 100, targetHit: false });
    expect(stopped.grossPct).toBeCloseTo(-5, 8);
    expect(stopped.netPct).toBeCloseTo(((95 * (1 - RATE)) / (100 * (1 + RATE)) - 1) * 100, 8);
    // El precio se sigue apuntando: sin el stop habría acabado en +10 %
    expect(stopped.withoutExitPct).toBeCloseTo(10, 8);

    expect(short).toMatchObject({ stopHit: false, exitReason: null, exitDate: null, exit: 45, withoutExitPct: null });
    expect(entry.netPct).toBeCloseTo(0.6 * stopped.netPct + 0.4 * short.netPct, 8);
    expect(view.standings.find((item) => item.key === 'claude').capital).toBeCloseTo(1000 * (1 + entry.netPct / 100), 8);
    // Lo que saltó por stop ya no es una posición abierta
    expect(entry.holdings.map((holding) => holding.ticker)).toEqual(['BBB']);
  });
});

describe('entrada a un precio y objetivo ejecutado', () => {
  const week = [
    ['2026-12-14', 100, 103, 99, 102],
    ['2026-12-15', 102, 104, 96, 97],
    ['2026-12-16', 97, 112, 96.5, 110],
  ];
  const price = { open: 100, high: 112, low: 96, close: 110, bars: bars(week) };
  const gapDown = { open: 100, high: 101, low: 94, close: 95, bars: bars([['2026-12-14', 100, 101, 99.5, 100], ['2026-12-15', 95, 96, 94, 95]]) };
  const gapUp = { open: 100, high: 107, low: 99, close: 106, bars: bars([['2026-12-14', 100, 101, 99, 100], ['2026-12-15', 106, 107, 105, 106]]) };

  test('sin precio de entrada se compra en la apertura; con él, cuando el mercado llega', () => {
    expect(betPath({ direction: 'LONG' }, price).fill).toEqual({ price: 100, date: '2026-12-14' });
    // No baja a 98 hasta el martes
    expect(betPath({ direction: 'LONG', entryLimit: 98 }, price).fill).toEqual({ price: 98, date: '2026-12-15' });
    // Una entrada por encima de la apertura se ejecuta en la apertura, que es mejor precio
    expect(betPath({ direction: 'LONG', entryLimit: 101 }, price).fill).toEqual({ price: 100, date: '2026-12-14' });
    // Con hueco, también a la apertura
    expect(betPath({ direction: 'LONG', entryLimit: 97 }, gapDown).fill).toEqual({ price: 95, date: '2026-12-15' });
    // Si el precio no llega, no hay operación
    expect(betPath({ direction: 'LONG', entryLimit: 95, stop: 90, target: 105 }, price)).toEqual({ fill: null, exit: null, unresolved: [] });
    // En un corto se vende cuando sube hasta ahí
    expect(betPath({ direction: 'SHORT', entryLimit: 104 }, price).fill).toEqual({ price: 104, date: '2026-12-15' });
    expect(betPath({ direction: 'SHORT', entryLimit: 113 }, price).fill).toBeNull();
  });

  test('el objetivo vende; sin el detalle por minutos de la sesión, cuenta lo peor', () => {
    expect(betPath({ direction: 'LONG', target: 108 }, price).exit).toEqual({ kind: 'target', price: 108, date: '2026-12-16' });
    expect(betPath({ direction: 'SHORT', target: 97 }, price).exit).toEqual({ kind: 'target', price: 97, date: '2026-12-15' });
    // Abre ya por encima del objetivo: se vende a esa apertura
    expect(betPath({ direction: 'LONG', target: 104 }, gapUp).exit).toEqual({ kind: 'target', price: 106, date: '2026-12-15' });

    // Stop y objetivo alcanzados en la misma sesión: cuenta el stop
    const wild = { open: 100, high: 110, low: 90, close: 104, bars: '[]' };
    expect(betPath({ direction: 'LONG', target: 105, stop: 95 }, wild).exit).toEqual({ kind: 'stop', price: 95, date: null });

    // Entra el martes a mitad de sesión: el máximo de ese día (104) pudo ser anterior, así que el
    // objetivo de 103 no se cumple hasta el miércoles
    expect(betPath({ direction: 'LONG', entryLimit: 98, target: 103 }, price)).toEqual({
      fill: { price: 98, date: '2026-12-15' },
      exit: { kind: 'target', price: 103, date: '2026-12-16' },
      // Con el detalle por minutos del martes se sabría si el objetivo llegó después de la entrada
      unresolved: ['2026-12-15'],
    });
    // El stop sí puede saltar el mismo día: queda por debajo de la entrada
    expect(betPath({ direction: 'LONG', entryLimit: 98, stop: 96.5 }, price).exit).toEqual({ kind: 'stop', price: 96.5, date: '2026-12-15' });

    // Una posición que ya estaba abierta y abre más allá de su objetivo se vende sin comprar nada más
    expect(betPath({ direction: 'LONG', entryLimit: 90, target: 99.5 }, price, { hasCarried: true })).toEqual({
      fill: null,
      exit: { kind: 'target', price: 100, date: '2026-12-14' },
      unresolved: [],
    });
  });

  test('una orden que no entra deja ese dinero sin invertir y no cuenta como apuesta', () => {
    const view = buildSimulationView({
      now: at('2026-12-20T12:00:00Z'),
      rounds: [settledRound(1, '2026-12-14')],
      entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 40, null, null, 95], ['BBB', 'LONG', 30, 52.5], ['CCC', 'LONG', 30, null, null, 98]])],
      prices: [
        { roundId: 1, ticker: 'AAA', ...price },
        price3('BBB', 50, 53, 49, 51),
        { roundId: 1, ticker: 'CCC', ...price },
      ],
    });
    const [entry] = view.rounds[0].entries;
    const [waiting, sold, bought] = entry.bets;

    // AAA no bajó a 95: ni entra ni paga comisión
    expect(waiting).toMatchObject({ filled: false, entry: null, exit: null, exitReason: null, grossPct: null, entryLimit: 95 });
    expect(waiting.netPct).toBeCloseTo(0, 10);

    // BBB llegó a su objetivo y se vendió ahí, aunque cerró más abajo
    expect(sold).toMatchObject({ filled: true, targetHit: true, exitReason: 'target', exit: 52.5, close: 51 });
    expect(sold.netPct).toBeCloseTo(((52.5 * (1 - RATE)) / (50 * (1 + RATE)) - 1) * 100, 8);
    expect(sold.withoutExitPct).toBeCloseTo(2, 8);

    // CCC entró el martes a 98 y llegó al cierre
    expect(bought).toMatchObject({ filled: true, fillDate: '2026-12-15', entry: 98, exit: 110, exitReason: null });
    expect(bought.grossPct).toBeCloseTo((110 / 98 - 1) * 100, 8);

    expect(entry.netPct).toBeCloseTo(0.3 * sold.netPct + 0.3 * bought.netPct, 8);
    expect(view.standings.find((item) => item.key === 'claude')).toMatchObject({ betsWon: 2, betsTotal: 2 });
    // Solo CCC sigue abierta: AAA no entró y BBB ya se vendió
    expect(entry.holdings.map((holding) => holding.ticker)).toEqual(['CCC']);
  });

  test('en una posición mantenida, la entrada solo afecta a lo que se compra de más', () => {
    const view = buildSimulationView({
      now: at('2026-12-27T12:00:00Z'),
      rounds: [settledRound(1, '2026-12-14'), settledRound(2, '2026-12-21')],
      prices: [price3('AAA', 100, 111, 99, 110), price3('BBB', 50, 51, 49, 50), { ...price3('AAA', 112, 122, 111, 121), roundId: 2 }],
      // La segunda semana quiere todo en AAA, pero solo compra más si baja a 105 (y no baja de 111)
      entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 50], ['BBB', 'LONG', 50]]), entryOf(2, 2, 'claude', [['AAA', 'LONG', 100, null, null, 105]])],
    });
    const [first, second] = view.rounds.map((round) => round.entries[0]);
    const [bet] = second.bets;
    const aaa = (500 / (1 + RATE)) * 1.1;
    const bbb = 500 / (1 + RATE);

    // Al cierre de la primera semana siguen abiertas las dos, sin comisión de venta
    expect(first.capitalAfter).toBeCloseTo(aaa + bbb, 8);
    // BBB no se repite: se vende al empezar la segunda y paga ahí su comisión
    const capital = first.capitalAfter - RATE * bbb;
    expect(second.rotationPct).toBeCloseTo(((RATE * bbb) / first.capitalAfter) * 100, 8);

    expect(bet).toMatchObject({ filled: true, fillDate: null, exitReason: null });
    expect(bet.entry).toBeCloseTo(110, 8);
    expect(bet.carriedPct).toBeCloseTo((aaa / capital) * 100, 6);
    // Lo que ya tenía sube de 110 a 121; el resto se queda en dinero
    expect(second.capitalAfter).toBeCloseTo(aaa * (121 / 110) + (capital - aaa), 6);
  });
});

describe('orden de las órdenes dentro de un día', () => {
  const date = '2026-12-14';
  /** Una semana de una sola sesión, con o sin su detalle por minutos ([apertura, máximo, mínimo]) */
  const session = (minutes, { h = 106, l = 94, ...extra } = {}) => ({
    open: 100,
    high: h,
    low: l,
    close: 101,
    bars: JSON.stringify([{ d: date, o: 100, h, l, c: 101, ...(minutes ? { m: minutes } : {}), ...extra }]),
  });
  // El día toca el stop (95) y el objetivo (105)
  const bet = { direction: 'LONG', stop: 95, target: 105 };
  const upThenDown = [[100.02, 101, 99.5], [101, 106, 100.5], [104, 104.5, 94], [95, 101, 94.5]];
  const downThenUp = [[100.02, 100.5, 94], [95, 106, 94.5], [105, 105.5, 101]];

  test('sin el detalle por minutos cuenta el stop, y la sesión queda señalada para pedirlo', () => {
    expect(betPath(bet, session(null))).toEqual({ fill: { price: 100, date }, exit: { kind: 'stop', price: 95, date }, unresolved: [date] });
    // Si ya se pidió y no lo hay, no se vuelve a pedir
    expect(betPath(bet, session(null, { mc: 1 })).unresolved).toEqual([]);
    expect(betPath(bet, session([], { mc: 1 }))).toEqual({ fill: { price: 100, date }, exit: { kind: 'stop', price: 95, date }, unresolved: [] });
    // Un día que solo toca una de las dos órdenes no tiene ninguna duda
    expect(betPath(bet, session(null, { l: 96 }))).toEqual({ fill: { price: 100, date }, exit: { kind: 'target', price: 105, date }, unresolved: [] });
  });

  test('con el detalle se sabe qué orden se alcanzó antes', () => {
    // La entrada es la apertura oficial (100), no la del primer minuto (100,02)
    expect(betPath(bet, session(upThenDown))).toEqual({ fill: { price: 100, date }, exit: { kind: 'target', price: 105, date }, unresolved: [] });
    expect(betPath(bet, session(downThenUp)).exit).toEqual({ kind: 'stop', price: 95, date });

    const short = { direction: 'SHORT', stop: 105, target: 95 };
    expect(betPath(short, session(upThenDown)).exit).toEqual({ kind: 'stop', price: 105, date });
    expect(betPath(short, session(downThenUp)).exit).toEqual({ kind: 'target', price: 95, date });

    // Las dos en el mismo minuto: ahí sí cuenta lo peor
    expect(betPath(bet, session([[100.02, 106, 94]])).exit).toEqual({ kind: 'stop', price: 95, date });
  });

  test('con entrada a mitad de sesión, el objetivo vale si llega después de entrar', () => {
    const limit = { direction: 'LONG', entryLimit: 98, target: 105 };
    const day = { l: 97.5 };

    // Sin detalle no se sabe si el máximo fue antes o después de entrar: no cuenta, y se pide
    expect(betPath(limit, session(null, day))).toEqual({ fill: { price: 98, date }, exit: null, unresolved: [date] });
    // Baja a 98 y después sube hasta el objetivo
    expect(betPath(limit, session([[100.02, 100.5, 99], [99, 99.5, 97.5], [98, 106, 97.8]], day))).toEqual({
      fill: { price: 98, date },
      exit: { kind: 'target', price: 105, date },
      unresolved: [],
    });
    // Sube hasta 106 antes de bajar a 98: cuando entra, el máximo ya había pasado
    expect(betPath(limit, session([[100.02, 106, 100], [104, 104.5, 97.5], [98, 99, 97.9]], day))).toEqual({ fill: { price: 98, date }, exit: null, unresolved: [] });
  });

  test('con un día a medias, lo que los minutos aún no han visto cuenta con la sesión entera', () => {
    // Los minutos guardados llegan hasta antes del movimiento; la barra diaria ya lo recoge
    expect(betPath(bet, session([[100.02, 101, 99.5]])).exit).toEqual({ kind: 'stop', price: 95, date });
    expect(betPath({ direction: 'LONG', target: 105 }, session([[100.02, 101, 99.5]])).exit).toEqual({ kind: 'target', price: 105, date });
  });

  test('la vista dice qué sesiones hay que pedir y marca la apuesta mientras tanto', () => {
    const build = (minutes) =>
      buildSimulationView({
        now: at('2026-12-20T12:00:00Z'),
        rounds: [settledRound(1, '2026-12-14')],
        entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 100, 105, 95]])],
        prices: [{ roundId: 1, ticker: 'AAA', ...session(minutes) }],
      });

    const before = build(null);
    expect(before.intraday).toEqual([{ roundId: 1, ticker: 'AAA', date }]);
    expect(before.rounds[0].entries[0].bets[0]).toMatchObject({ exitReason: 'stop', orderPending: true });

    const after = build(upThenDown);
    expect(after.intraday).toEqual([]);
    expect(after.rounds[0].entries[0].bets[0]).toMatchObject({ exitReason: 'target', exit: 105, orderPending: false });
  });
});

describe('posiciones que se mantienen de una semana a otra', () => {
  const rounds = [settledRound(1, '2026-12-14'), settledRound(2, '2026-12-21')];
  const prices = [
    price(1, 'AAA', 100, 111, 99, 110),
    price(2, 'AAA', 112, 122, 111, 121), // abre con hueco: 110 → 112
    price(2, 'BBB', 50, 56, 49, 55),
  ];
  const standingOf = (view) => view.standings.find((item) => item.key === 'claude');
  const capitalOf = (view) => standingOf(view).capital;
  const build = (secondWeek) =>
    buildSimulationView({
      now: at('2026-12-27T12:00:00Z'),
      rounds,
      prices,
      entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 100]]), ...(secondWeek ? [entryOf(2, 2, 'claude', secondWeek)] : [])],
    });
  /** Lo que vale AAA al cierre de la primera semana: comprada con su comisión y un 10 % arriba */
  const value = (1000 / (1 + RATE)) * 1.1;

  test('al cierre no se vende nada: lo abierto se valora a ese precio y aún no paga comisión de venta', () => {
    const view = build(null);
    const [bet] = view.rounds[0].entries[0].bets;

    expect(capitalOf(view)).toBeCloseTo(value, 8);
    expect(bet).toMatchObject({ carriedPct: 0, keptPct: 0, entry: 100 });
    expect(bet.netPct).toBeCloseTo((1.1 / (1 + RATE) - 1) * 100, 8);
    // Tiene AAA entera: es lo que puede mantener
    expect(view.rounds[0].entries[0].holdings).toEqual([{ ticker: 'AAA', direction: 'LONG', price: 110, value: expect.closeTo(1097.2569, 3), sharePct: expect.closeTo(100, 8) }]);
    // Solo ha pagado la compra
    expect(view.rounds[0].entries[0].feesPct).toBeCloseTo((RATE / (1 + RATE)) * 100, 8);
    expect(view.rounds[0].entries[0].rotationPct).toBe(0);
  });

  test('repetir el activo en la misma dirección no vende ni recompra, y el fin de semana cuenta', () => {
    const view = build([['AAA', 'LONG', 100]]);
    const [first, second] = view.rounds.map((round) => round.entries[0]);

    // Una sola comisión en dos semanas: la de la primera compra
    expect(capitalOf(view)).toBeCloseTo((1000 / (1 + RATE)) * 1.21, 8);
    expect(standingOf(view).feesPct).toBeCloseTo((RATE / (1 + RATE)) * 100, 8);
    expect(second.feesPct).toBeCloseTo(0, 10);
    expect(first.bets[0].keptPct).toBeCloseTo(100, 8);
    // Su entrada de la segunda semana es el cierre de la primera, no la apertura del lunes
    expect(second.bets[0]).toMatchObject({ open: 112, close: 121 });
    expect(second.bets[0].entry).toBeCloseTo(110, 8);
    expect(second.bets[0].carriedPct).toBeCloseTo(100, 8);
    expect(second.bets[0].grossPct).toBeCloseTo(10, 8);
    expect(second.bets[0].netPct).toBeCloseTo(10, 8);
  });

  test('una semana liquidada no cambia al importar la siguiente, se repita o no', () => {
    const alone = build(null).rounds[0].entries[0];

    for (const secondWeek of [[['AAA', 'LONG', 100]], [['BBB', 'LONG', 100]], [['AAA', 'LONG', 50], ['BBB', 'LONG', 50]]]) {
      const [first] = build(secondWeek).rounds.map((round) => round.entries[0]);
      expect(first.netPct).toBe(alone.netPct);
      expect(first.capitalAfter).toBe(alone.capitalAfter);
      expect(first.bets[0].netPct).toBe(alone.bets[0].netPct);
    }
  });

  test('lo que no se repite se vende al empezar la semana siguiente y paga ahí su comisión', () => {
    const view = build([['BBB', 'LONG', 100]]);
    const [first, second] = view.rounds.map((round) => round.entries[0]);

    expect(first.capitalAfter).toBeCloseTo(value, 8);
    expect(first.bets[0].keptPct).toBe(0);
    expect(second.rotationPct).toBeCloseTo(RATE * 100, 8);
    // Vende AAA (comisión), compra BBB (comisión) y BBB sube un 10 %
    expect(second.capitalAfter).toBeCloseTo(((value * (1 - RATE)) / (1 + RATE)) * 1.1, 8);
    expect(second.feesPct).toBeCloseTo((RATE + (RATE * (1 - RATE)) / (1 + RATE)) * 100, 8);
    expect(second.bets[0]).toMatchObject({ ticker: 'BBB', carriedPct: 0, entry: 50 });
  });

  test('si baja el peso se vende la diferencia; si cambia de dirección o saltó el stop, todo', () => {
    const half = build([['AAA', 'LONG', 50], ['BBB', 'LONG', 50]]);
    // Se queda la mitad del capital en AAA: la comisión de venta es solo de lo que sobra
    const capital = (value * (1 - RATE)) / (1 - RATE / 2);
    expect(half.rounds[0].entries[0].capitalAfter).toBeCloseTo(value, 8);
    expect(half.rounds[0].entries[0].bets[0].keptPct).toBeCloseTo(((capital / 2) / value) * 100, 8);
    expect(half.rounds[1].entries[0].rotationPct).toBeCloseTo(((value - capital) / value) * 100, 8);
    expect(half.rounds[1].entries[0].bets[0].carriedPct).toBeCloseTo(100, 8);
    expect(half.rounds[1].entries[0].bets[1]).toMatchObject({ ticker: 'BBB', carriedPct: 0, entry: 50 });

    const more = buildSimulationView({
      now: at('2026-12-27T12:00:00Z'),
      rounds,
      prices: [...prices, price(1, 'BBB', 50, 51, 49, 50)],
      entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 50], ['BBB', 'LONG', 50]]), entryOf(2, 2, 'claude', [['AAA', 'LONG', 100]])],
    });
    // AAA pasa de la mitad a todo: lo que ya tenía sigue y el resto se compra en la apertura
    const grown = more.rounds[1].entries[0].bets[0];
    expect(grown.carriedPct).toBeGreaterThan(50);
    expect(grown.carriedPct).toBeLessThan(55);
    expect(grown.entry).toBeGreaterThan(110);
    expect(grown.entry).toBeLessThan(112);

    const flipped = build([['AAA', 'SHORT', 100]]);
    expect(flipped.rounds[0].entries[0].capitalAfter).toBeCloseTo(value, 8);
    expect(flipped.rounds[1].entries[0].rotationPct).toBeCloseTo(RATE * 100, 8);
    expect(flipped.rounds[1].entries[0].bets[0]).toMatchObject({ carriedPct: 0, entry: 112 });

    const stopped = buildSimulationView({
      now: at('2026-12-27T12:00:00Z'),
      rounds,
      prices,
      entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 100, null, 99.5]]), entryOf(2, 2, 'claude', [['AAA', 'LONG', 100]])],
    });
    // El stop sí vende esa misma semana, con su comisión; la siguiente no queda nada que mantener ni que vender
    expect(stopped.rounds[0].entries[0].bets[0]).toMatchObject({ stopHit: true, exit: 99.5, keptPct: 0 });
    expect(stopped.rounds[0].entries[0].capitalAfter).toBeCloseTo((1000 / (1 + RATE)) * 0.995 * (1 - RATE), 8);
    expect(stopped.rounds[1].entries[0].rotationPct).toBe(0);
    expect(stopped.rounds[1].entries[0].bets[0]).toMatchObject({ carriedPct: 0, entry: 112 });
  });

  test('una semana sin jugar por medio corta la cadena: lo abierto se vendió y su comisión se paga al volver', () => {
    const view = buildSimulationView({
      now: at('2027-01-03T12:00:00Z'),
      rounds: [settledRound(1, '2026-12-14'), settledRound(2, '2026-12-28')],
      prices: [price(1, 'AAA', 100, 111, 99, 110), price(2, 'AAA', 112, 122, 111, 121)],
      entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 100]]), entryOf(2, 2, 'claude', [['AAA', 'LONG', 100]])],
    });
    expect(view.rounds[0].entries[0].bets[0].keptPct).toBe(0);
    expect(view.rounds[1].entries[0].rotationPct).toBeCloseTo(RATE * 100, 8);
    expect(view.rounds[1].entries[0].bets[0]).toMatchObject({ carriedPct: 0, entry: 112 });
  });

  test('el prompt de la semana siguiente enseña lo que tiene abierto', () => {
    const { rounds: views } = build([['AAA', 'LONG', 50], ['BBB', 'LONG', 50]]);
    const prompt = buildPrompt({ modelKey: 'claude', week: getWeek('2026-12-28'), rounds: views });

    expect(prompt).toContain('Al cierre del jueves, 24 de diciembre de 2026 tenías estas posiciones abiertas.');
    expect(prompt).toContain('las demás se venden a ese cierre y pagan su comisión esta semana');
    expect(prompt).toContain('ticker,direccion,precio_cierre,valor,peso_actual');
    expect(prompt).toMatch(/AAA,LARGO,121\.00,\d+\.\d\d,\d\d\.\d\d\nBBB,LARGO,55\.00,\d+\.\d\d,\d\d\.\d\d/);
    // Cada apuesta va contada: la que venía de antes y la que compró
    expect(prompt).toContain('Semana 2026-12-21: +9.73 % · comisiones -0.25 pt (0.13 por vender lo que no repetiste)');
    expect(prompt).toContain('La mantenías de la semana anterior: partías de su cierre, 110.00. Seguía abierta al cierre de la semana, a 121.00.');
    expect(prompt).toContain('- BBB · LARGO · peso 50 · convicción 6\n  Tu tesis: «Tesis de BBB, con coma»\n  Órdenes: ninguna\n  Entraste a 50.00. Seguía abierta al cierre de la semana, a 55.00.');
    // Otro modelo no ve nada de esto
    expect(buildPrompt({ modelKey: 'grok', week: getWeek('2026-12-28'), rounds: views })).not.toContain('AAA');
  });
});

describe('dividendos', () => {
  // AAA reparte 0,50 $ el martes 15: ese día ya cotiza sin él
  const week = [
    ['2026-12-14', 100, 101, 99.6, 100],
    ['2026-12-15', 99.5, 100, 99, 99.5],
    ['2026-12-16', 99.5, 100, 99, 100],
  ];
  const withDividend = (date, amount, list = week) => JSON.stringify(list.map(([d, o, h, l, c]) => ({ d, o, h, l, c, ...(d === date ? { dv: amount } : {}) })));
  const aaa = (barsJson, roundId = 1) => ({ roundId, ticker: 'AAA', open: 100, high: 101, low: 99, close: 100, bars: barsJson });
  const one = (list, barsJson) =>
    buildSimulationView({ now: at('2026-12-20T12:00:00Z'), rounds: [{ ...settledRound(1, '2026-12-14'), commissionRate: 0 }], entries: [entryOf(1, 1, 'claude', list)], prices: [aaa(barsJson)] }).rounds[0].entries[0];

  test('el largo que lo tenía la víspera lo cobra; el corto lo paga', () => {
    const long = one([['AAA', 'LONG', 100]], withDividend('2026-12-15', 0.5));
    expect(long.bets[0].dividendPct).toBeCloseTo(0.5, 8);
    expect(long.bets[0].grossPct).toBeCloseTo(0.5, 8);
    expect(long.netPct).toBeCloseTo(0.5, 8);
    expect(long.dividendPct).toBeCloseTo(0.5, 8);

    const short = one([['AAA', 'SHORT', 100]], withDividend('2026-12-15', 0.5));
    expect(short.bets[0].dividendPct).toBeCloseTo(-0.5, 8);
    expect(short.netPct).toBeCloseTo(-0.5, 8);

    // Sin dividendos en la semana, nada cambia
    expect(one([['AAA', 'LONG', 100]], bars(week)).bets[0]).toMatchObject({ dividendPct: 0, netPct: 0 });
  });

  test('quien compra el mismo día en que ya cotiza sin él no lo cobra', () => {
    // El dividendo es del lunes 14 y se entra en esa apertura
    expect(one([['AAA', 'LONG', 100]], withDividend('2026-12-14', 0.5)).bets[0].dividendPct).toBe(0);
    // Con una orden que entra el martes, el dividendo del martes tampoco cuenta; el del miércoles, sí
    const limit = [['AAA', 'LONG', 100, null, null, 99.2]];
    expect(one(limit, withDividend('2026-12-15', 0.5)).bets[0]).toMatchObject({ fillDate: '2026-12-15', dividendPct: 0 });
    expect(one(limit, withDividend('2026-12-16', 0.5)).bets[0].dividendPct).toBeCloseTo((0.5 / 99.2) * 100, 8);
  });

  test('lo que saltó por stop antes de esa fecha no lo cobra; si salta ese mismo día, sí', () => {
    const stop = [['AAA', 'LONG', 100, null, 99.2]];
    // El stop de 99,20 salta el martes 15 (mínimo 99)
    expect(one(stop, withDividend('2026-12-16', 0.5)).bets[0]).toMatchObject({ exitReason: 'stop', exitDate: '2026-12-15', dividendPct: 0 });
    const sameDay = one(stop, withDividend('2026-12-15', 0.5)).bets[0];
    expect(sameDay.dividendPct).toBeCloseTo(0.5, 8);
    // Sin el stop habría cobrado igual el dividendo y acabado plana
    expect(sameDay.withoutExitPct).toBeCloseTo(0.5, 8);
  });

  test('una posición mantenida cobra también el del lunes, y el índice cobra los suyos', () => {
    const second = [['2026-12-21', 101, 102, 100, 101], ['2026-12-22', 101, 102, 100, 102]];
    const spy = (roundId, list, date = null) => ({ roundId, ticker: 'SPY', open: list[0][1], high: 710, low: 690, close: list[list.length - 1][4], bars: withDividend(date, 1.4, list) });
    const view = buildSimulationView({
      now: at('2026-12-27T12:00:00Z'),
      rounds: [{ ...settledRound(1, '2026-12-14'), commissionRate: 0 }, { ...settledRound(2, '2026-12-21'), commissionRate: 0 }],
      entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 100]]), entryOf(2, 2, 'claude', [['AAA', 'LONG', 100]])],
      prices: [
        aaa(bars(week)),
        { roundId: 2, ticker: 'AAA', open: 101, high: 102, low: 100, close: 102, bars: withDividend('2026-12-21', 0.5, second) },
        spy(1, [['2026-12-14', 700, 705, 695, 700], ['2026-12-15', 700, 705, 695, 700]], '2026-12-14'),
        spy(2, [['2026-12-21', 700, 705, 695, 700], ['2026-12-22', 700, 705, 695, 700]], '2026-12-21'),
      ],
    });

    // AAA: de 100 (cierre anterior) a 102, más 0,50 de dividendo
    expect(view.rounds[1].entries[0].bets[0].dividendPct).toBeCloseTo(0.5, 8);
    expect(view.rounds[1].entries[0].netPct).toBeCloseTo(2.5, 8);
    // El índice entra el lunes 14, así que ese dividendo no le toca; el del 21 sí, porque ya lo tenía
    expect(view.rounds[0].benchmark.pct).toBeCloseTo(0, 8);
    expect(view.rounds[1].benchmark.pct).toBeCloseTo(0.2, 8);
  });
});

describe('comisiones y órdenes', () => {
  const week = [
    ['2026-12-14', 100, 101, 96, 97],
    ['2026-12-15', 97, 98, 93, 94],
    ['2026-12-16', 94, 112, 94, 110],
  ];
  const prices = [{ roundId: 1, ticker: 'AAA', open: 100, high: 112, low: 93, close: 110, bars: bars(week) }];
  const build = (list) => buildSimulationView({ now: at('2026-12-20T12:00:00Z'), rounds: [settledRound(1, '2026-12-14')], entries: [entryOf(1, 1, 'claude', list)], prices });

  test('las comisiones de la semana van en puntos: la compra y, si una orden vende, esa venta', () => {
    const held = build([['AAA', 'LONG', 100]]).rounds[0].entries[0];
    expect(held.feesPct).toBeCloseTo((RATE / (1 + RATE)) * 100, 8);

    const stopped = build([['AAA', 'LONG', 100, null, 95]]).rounds[0].entries[0];
    expect(stopped.feesPct).toBeCloseTo(((RATE + 0.95 * RATE) / (1 + RATE)) * 100, 8);
  });

  test('«órdenes» es la diferencia con jugar las mismas apuestas sin ninguna orden', () => {
    const plain = build([['AAA', 'LONG', 100]]);
    // Sin órdenes no hay nada que comparar
    expect(plain.rounds[0].entries[0]).toMatchObject({ hasOrders: false, ordersPct: null });
    expect(plain.standings.find((item) => item.key === 'claude').ordersPct).toBeNull();

    // El stop de 95 la saca en −5 % y la semana acaba en +10 %: le cuesta la diferencia
    const stopped = build([['AAA', 'LONG', 100, null, 95]]);
    const [entry] = stopped.rounds[0].entries;
    expect(entry.hasOrders).toBe(true);
    expect(entry.ordersPct).toBeCloseTo(entry.netPct - plain.rounds[0].entries[0].netPct, 8);
    expect(entry.ordersPct).toBeLessThan(-14);
    const standing = stopped.standings.find((item) => item.key === 'claude');
    expect(standing.ordersPct).toBeCloseTo(entry.ordersPct, 8);
    expect(standing.feesPct).toBeCloseTo(entry.feesPct, 8);

    // Una entrada más barata suma: compra a 94 en vez de a 100
    const cheaper = build([['AAA', 'LONG', 100, null, null, 94]]).rounds[0].entries[0];
    expect(cheaper.ordersPct).toBeGreaterThan(6);
  });
});

describe('notas del modelo', () => {
  const answer = (notas) => JSON.stringify({ modelo: 'X', ...(notas === undefined ? {} : { notas }), apuestas: [{ ticker: 'SPY', direccion: 'LARGO', peso: 100, conviccion: 5, tesis: 'a' }] });

  test('se leen de la respuesta, son opcionales y se recortan', () => {
    expect(parseModelResponse(answer('  Mis stops saltan\npor ruido: los alejo.  ')).data.notes).toBe('Mis stops saltan por ruido: los alejo.');
    expect(parseModelResponse(answer(undefined)).data.notes).toBeNull();
    expect(parseModelResponse(answer(null)).data.notes).toBeNull();
    expect(parseModelResponse(answer('null')).data.notes).toBeNull();
    expect(parseModelResponse(answer('x'.repeat(500))).data.notes).toHaveLength(400);
  });

  test('el prompt devuelve al modelo sus cuatro últimas notas y cuenta solo sus cuatro últimas semanas', () => {
    const mondays = ['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'];
    const { rounds } = buildSimulationView({
      now: at('2026-12-20T12:00:00Z'),
      rounds: mondays.map((weekStart, index) => ({ ...settledRound(index + 1, weekStart), commissionRate: 0 })),
      entries: mondays.map((weekStart, index) => ({ ...entryOf(index + 1, index + 1, 'claude', [[`T${String.fromCharCode(65 + index)}`, 'LONG', 100]]), notes: index === 1 ? null : `Nota de la semana ${index + 1}` })),
      prices: mondays.map((weekStart, index) => price(index + 1, `T${String.fromCharCode(65 + index)}`, 100, 102, 99, 101)),
    });
    const prompt = buildPrompt({ modelKey: 'claude', week: getWeek('2026-12-21'), rounds });

    expect(rounds[5].entries[0].notes).toBe('Nota de la semana 6');
    // Las cuatro últimas semanas, contadas; las dos primeras, en la tabla compacta
    expect(prompt).toContain('Tus últimas 4 semanas, apuesta a apuesta.');
    expect(prompt).toContain('Semana 2026-11-23: +1.00 %');
    expect(prompt).not.toContain('Semana 2026-11-16:');
    expect(prompt).toContain('Tus semanas anteriores, resumidas en CSV');
    expect(prompt).toContain('2026-11-09,TA,LARGO,100,6,,100.00,102.00,99.00,101.00,101.00,cierre,,,no,1.00');
    expect(prompt).toContain('2026-11-16,TB,LARGO,100,6,');
    expect(prompt).not.toContain('2026-11-23,TC,LARGO');
    // Las notas: las cuatro últimas que dejó (la semana 2 no dejó ninguna)
    expect(prompt).toContain('TUS NOTAS\nLo que te dejaste escrito en semanas anteriores:\n- 2026-11-23: «Nota de la semana 3»\n- 2026-11-30: «Nota de la semana 4»\n- 2026-12-07: «Nota de la semana 5»\n- 2026-12-14: «Nota de la semana 6»\nUsa tu historial y tus notas');
    expect(prompt).not.toContain('Nota de la semana 1');
    // Otro modelo no las ve
    expect(buildPrompt({ modelKey: 'grok', week: getWeek('2026-12-21'), rounds })).not.toContain('Nota de la semana');
  });
});

describe('referencias: tu cartera y la curva de capital', () => {
  test('tu rendimiento de cada semana se aplica a los mismos 1.000 $', () => {
    const view = buildSimulationView({ ...sampleRows(), ownerPct: { '2026-12-14': 2, '2026-12-21': -1, '2026-12-28': 0.5 } });

    expect(view.owner).toMatchObject({ key: 'owner', name: 'Tú', weeks: 2, greenWeeks: 1 });
    expect(view.owner.capital).toBeCloseTo(1000 * 1.02 * 0.99, 8);
    expect(view.owner.live.netPct).toBeCloseTo(0.5, 8);
    expect(view.rounds.map((round) => round.owner?.pct)).toEqual([2, -1, 0.5]);

    // Sin datos de la cartera, la referencia se queda en el capital inicial
    const without = buildSimulationView(sampleRows());
    expect(without.owner).toMatchObject({ capital: 1000, weeks: 0, live: null });
    expect(without.rounds[0].owner).toBeNull();
  });

  test('la curva lleva el capital de todos al inicio, tras cada semana liquidada y el provisional', () => {
    const { curve } = buildSimulationView({ ...sampleRows(), ownerPct: { '2026-12-14': 2, '2026-12-21': -1 } });

    expect(curve.map((point) => `${point.number} ${point.weekStart} ${point.provisional}`)).toEqual([
      '0 null false',
      '1 2026-12-14 false',
      '2 2026-12-21 false',
      '3 2026-12-28 true',
    ]);
    expect(curve[0].capital).toEqual({ chatgpt: 1000, claude: 1000, gemini: 1000, grok: 1000, benchmark: 1000, owner: 1000 });
    expect(curve[1].capital.claude).toBeCloseTo(1100, 6);
    expect(curve[1].capital.grok).toBeCloseTo(900, 6);
    // Grok no jugó la segunda semana: sigue donde estaba
    expect(curve[2].capital).toMatchObject({ chatgpt: 1000, gemini: 1000 });
    expect(curve[2].capital.grok).toBeCloseTo(900, 6);
    expect(curve[2].capital.claude).toBeCloseTo(990, 6);
    expect(curve[2].capital.benchmark).toBeCloseTo(1020.1, 6);
    expect(curve[2].capital.owner).toBeCloseTo(1009.8, 6);
    expect(curve[3].capital.claude).toBeCloseTo(1039.5, 6);
    expect(curve[3].capital.owner).toBeCloseTo(1009.8, 6);
  });

  test('tu semana va de la apertura al cierre, y entre semanas seguidas no se corta', () => {
    const weeks = ['2026-12-14', '2026-12-21', '2027-01-04'].map(getWeek);
    const periods = ownerPeriods(weeks, at('2027-01-05T18:00:00Z'));

    expect(periods.map((period) => [period.weekStart, new Date(period.from).toISOString(), new Date(period.to).toISOString()])).toEqual([
      ['2026-12-14', '2026-12-14T14:30:00.000Z', '2026-12-18T22:30:00.000Z'],
      ['2026-12-21', '2026-12-18T22:30:00.000Z', '2026-12-24T19:30:00.000Z'],
      // Hay una semana sin jugar por medio: esta empieza en su apertura. Y sigue en curso
      ['2027-01-04', '2027-01-04T14:30:00.000Z', '2027-01-05T18:00:00.000Z'],
    ]);
    // Una semana que aún no ha empezado no tiene periodo
    expect(ownerPeriods(weeks, at('2026-12-14T10:00:00Z'))).toEqual([]);
  });

  test('tu rendimiento no cuenta lo aportado y sí lo ganado con ventas', () => {
    const snapshot = (id, iso, totalInvested, totalValue) => ({ id, date: new Date(iso), totalInvested, totalValue });
    const periods = [
      { weekStart: '2026-12-14', from: at('2026-12-14T14:30:00Z'), to: at('2026-12-18T22:30:00Z') },
      { weekStart: '2026-12-21', from: at('2026-12-18T22:30:00Z'), to: at('2026-12-24T19:30:00Z') },
      { weekStart: '2026-12-28', from: at('2026-12-28T14:30:00Z'), to: at('2026-12-28T15:00:00Z') },
      { weekStart: '2027-01-04', from: at('2027-01-04T14:30:00Z'), to: at('2027-01-08T22:30:00Z') },
    ];
    const a = snapshot(1, '2026-12-14T14:00:38Z', 20000, 22000);
    const b = snapshot(2, '2026-12-18T22:00:38Z', 25000, 27440); // 5.000 aportados y 440 ganados
    const c = snapshot(3, '2026-12-24T19:00:38Z', 15000, 17000); // vende 10.000 de coste con 300 de ganancia
    const d = snapshot(4, '2026-12-28T14:00:38Z', 15000, 17000);
    const old = snapshot(5, '2026-12-30T10:00:00Z', 15000, 17000);
    const trades = [{ date: new Date('2026-12-22T16:00:00Z'), cumulativeGain: 300 }];

    const pct = ownerWeeklyPct(periods, [a, b, b, c, d, d, old, snapshot(6, '2027-01-08T22:00:38Z', 15000, 18000)], trades);
    expect(pct['2026-12-14']).toBeCloseTo((440 / 27000) * 100, 8);
    // Latente: 2.440 → 2.000, más 300 realizados = −140 sobre los 27.440 que había
    expect(pct['2026-12-21']).toBeCloseTo((-140 / 27440) * 100, 8);
    // La misma foto al principio y al final: todavía no hay nada que medir
    expect(pct['2026-12-28']).toBeNull();
    // Sin una foto cercana al inicio no se inventa el dato
    expect(pct['2027-01-04']).toBeNull();
    expect(ownerWeeklyPct([periods[0]], [null, b], [])).toEqual({ '2026-12-14': null });
  });
});

describe('recorrido de precio de una apuesta', () => {
  test('con stop y objetivo, van en los extremos: lo malo a la izquierda, sea largo o corto', () => {
    const long = trackScale({ direction: 'LONG', stop: 90, target: 120 }, 100);
    expect(long).toMatchObject({ hasStop: true, hasTarget: true, isFree: false });
    expect(long.at(90)).toBeCloseTo(0, 8);
    expect(long.at(120)).toBeCloseTo(100, 8);
    expect(long.at(100)).toBeCloseTo(100 / 3, 8);
    // Fuera de la línea no se pinta nada
    expect(long.at(80)).toBe(0);
    expect(long.at(130)).toBe(100);

    // En un corto el stop está por encima del precio, pero sigue a la izquierda
    const short = trackScale({ direction: 'SHORT', stop: 110, target: 80 }, 100);
    expect(short.at(110)).toBeCloseTo(0, 8);
    expect(short.at(80)).toBeCloseTo(100, 8);
    expect(short.at(95)).toBeGreaterThan(short.at(100));
  });

  test('un lado sin orden queda abierto y deja sitio a la entrada fijada', () => {
    const scale = trackScale({ direction: 'LONG', stop: 96, target: null }, 100, [98]);
    expect(scale).toMatchObject({ hasStop: true, hasTarget: false, isFree: false });
    expect(scale.at(96)).toBeCloseTo(0, 8);
    expect(scale.at(98)).toBeGreaterThan(0);
    expect(scale.at(98)).toBeLessThan(scale.at(100));
    expect(scale.at(100)).toBeLessThan(100);
  });

  test('sin stop ni objetivo usa un margen fijo, que se ensancha si el precio se aleja más', () => {
    const calm = trackScale({ direction: 'LONG', stop: null, target: null }, 100, [101]);
    expect(calm).toMatchObject({ hasStop: false, hasTarget: false, isFree: true });
    expect(calm.edges.left).toBeCloseTo(-5, 8);
    expect(calm.edges.right).toBeCloseTo(5, 8);
    expect(calm.at(100)).toBeCloseTo(50, 8);
    expect(calm.at(101)).toBeCloseTo(60, 8);

    const wild = trackScale({ direction: 'LONG', stop: null, target: null }, 100, [110]);
    expect(wild.edges.right).toBeCloseTo(12, 8);
    expect(wild.at(110)).toBeLessThan(100);

    // En un corto los extremos dicen cuánto se mueve el precio: sube a la izquierda y baja a la derecha
    const short = trackScale({ direction: 'SHORT', stop: null, target: null }, 100);
    expect(short.edges.left).toBeCloseTo(5, 8);
    expect(short.edges.right).toBeCloseTo(-5, 8);
  });

  test('a favor es subir en un largo y bajar en un corto', () => {
    expect(isInFavor({ direction: 'LONG' }, 100, 101)).toBe(true);
    expect(isInFavor({ direction: 'LONG' }, 100, 99)).toBe(false);
    expect(isInFavor({ direction: 'SHORT' }, 100, 99)).toBe(true);
    expect(isInFavor({ direction: 'SHORT' }, 100, 101)).toBe(false);
  });
});

describe('prompt y exportación', () => {
  const week = getWeek('2026-12-28');

  test('la primera semana lleva las fechas, las reglas y el formato, sin historial', () => {
    const prompt = buildPrompt({ modelKey: 'chatgpt', week, rounds: [] });

    expect(prompt).toContain('apertura de Wall Street del lunes, 28 de diciembre de 2026');
    expect(prompt).toContain('cierre de Wall Street del jueves, 31 de diciembre de 2026. Esta semana no hay bolsa el viernes, 1 de enero.');
    expect(prompt).toContain('Tú decides cuántos: uno solo o varios, sin límite.');
    expect(prompt).not.toMatch(/entre 1 y 3|50/);
    expect(prompt).toContain('Cada compra y cada venta paga un 0,25 % de comisión');
    expect(prompt).toContain('Cambiar toda la cartera cuesta alrededor de un 0,5 % cada semana; lo que mantienes no paga.');
    expect(prompt).toContain('5. «entrada» es opcional. Con null entras en la apertura de la primera sesión.');
    expect(prompt).toContain('Pon un precio solo si prefieres quedarte fuera antes que entrar a otro: con null entras seguro.');
    expect(prompt).toContain('6. «stop» y «objetivo» también son órdenes reales');
    expect(prompt).toContain('se mira el precio minuto a minuto para saber cuál fue antes');
    expect(prompt).toContain('7. Al cierre de la semana no se vende nada');
    expect(prompt).toContain('esa venta paga su comisión en la semana nueva');
    expect(prompt).toContain('Si repites un activo en la misma dirección, la posición sigue abierta');
    expect(prompt).toContain('8. Los dividendos cuentan');
    expect(prompt).toContain('"entrada": null,');
    expect(prompt).toContain('"esfuerzo": "tu nivel de razonamiento en esta respuesta, o null"');
    expect(prompt).toContain('"notas": "lo que quieres recordar la semana que viene, o null"');
    expect(prompt).toContain('esto es lo único que conservarás de esta. 400 caracteres como mucho');
    expect(prompt).toContain('Es tu primera semana. Empiezas con 1.000,00 $ ficticios y sin posiciones abiertas.');
    expect(prompt).toContain('"apuestas": [');
    // Sin historial no hay nada que contar ni notas que devolver
    expect(prompt).not.toContain('```csv');
    expect(prompt).not.toContain('TUS NOTAS');
  });

  test('con semanas liquidadas, cada modelo recibe solo su propio historial, apuesta a apuesta', () => {
    const { rounds } = buildSimulationView(sampleRows());
    const claude = buildPrompt({ modelKey: 'claude', week: getWeek('2027-01-04'), rounds });

    expect(claude).toContain('ahora tienes 990,00 $ (−1,00 %) tras 2 semanas, con lo que sigue abierto valorado a su último cierre.');
    expect(claude).toContain('el S&P 500 hizo +2,01 %');
    expect(claude).toContain('- 2026-12-14: +10,00 %; S&P 500 +1,00 %');
    expect(claude).toContain('- 2026-12-21: −10,00 %; S&P 500 +1,00 %');
    expect(claude).toContain('Tus últimas 2 semanas, apuesta a apuesta.');
    expect(claude).toContain('Semana 2026-12-14: +10.00 % · S&P 500 +1.00 % · comisiones 0.00 pt · tus órdenes 0.00 pt');
    expect(claude).toContain(
      '- AAA · LARGO · peso 50 · convicción 6\n  Tu tesis: «Tesis de AAA, con coma»\n  Órdenes: stop 95.00 · objetivo 125.00\n  Entraste a 100.00. Seguía abierta al cierre de la semana, a 110.00.\n  Semana: máximo 121.00 · mínimo 98.00 · cierre 110.00\n  Resultado: +10.00 % neto.'
    );
    expect(claude).toContain('- BBB · CORTO · peso 50 · convicción 6\n  Tu tesis: «Tesis de BBB, con coma»\n  Órdenes: ninguna');
    expect(claude).toContain('Semana 2026-12-21: -10.00 % · S&P 500 +1.00 %');
    expect(claude).toContain('- CCC · LARGO · peso 100 · convicción 6');
    expect(claude).toContain('TUS NOTAS\nTodavía no te has dejado ninguna nota.');
    // La semana anterior a la del prompt no la jugó liquidada: no hay nada que mantener
    expect(claude).toContain('TUS POSICIONES ABIERTAS\nNo tienes posiciones abiertas');
    // La semana en curso no está liquidada: no entra
    expect(claude).not.toContain('Semana 2026-12-28');

    const grok = buildPrompt({ modelKey: 'grok', week: getWeek('2027-01-04'), rounds });
    expect(grok).toContain('ahora tienes 900,00 $ (−10,00 %) tras 1 semana, con lo que sigue abierto valorado a su último cierre.');
    expect(grok).toContain('Tu última semana, apuesta a apuesta.');
    expect(grok).toContain('- AAA · CORTO · peso 100 · convicción 6');
    expect(grok).not.toContain('CCC');

    expect(buildPrompt({ modelKey: 'gemini', week: getWeek('2027-01-04'), rounds })).toContain('Es tu primera semana');
  });

  test('una apuesta cerrada por su stop dice cuándo salió y cómo habría acabado sin él', () => {
    const { rounds } = buildSimulationView({
      now: at('2026-12-20T12:00:00Z'),
      rounds: [settledRound(1, '2026-12-14')],
      entries: [entryOf(1, 1, 'claude', [['AAA', 'LONG', 60, 120, 95], ['BBB', 'LONG', 40, null, null, 40]])],
      prices: [
        { roundId: 1, ticker: 'AAA', open: 100, high: 112, low: 93, close: 110, bars: bars([['2026-12-14', 100, 101, 96, 97], ['2026-12-15', 97, 98, 93, 94], ['2026-12-16', 94, 112, 94, 110]]) },
        { roundId: 1, ticker: 'BBB', open: 50, high: 51, low: 44, close: 45, bars: bars([['2026-12-14', 50, 51, 44, 45]]) },
      ],
    });
    const prompt = buildPrompt({ modelKey: 'claude', week: getWeek('2026-12-21'), rounds });

    expect(prompt).toContain('  Órdenes: stop 95.00 · objetivo 120.00\n  Entraste el lunes 14 a 100.00. Saliste el martes 15 a 95.00 por el stop.');
    expect(prompt).toContain('Resultado: -5.47 % neto (-5.00 % antes de comisiones). Sin esa orden habría acabado la semana en +10.00 %, también antes de comisiones.');
    expect(prompt).toContain('  Órdenes: entrada 40.00\n  No entraste: el precio no llegó a 40.00 y ese capital quedó sin invertir.');
    expect(prompt).toMatch(/tus órdenes -\d+\.\d\d pt/);
    // Lo que cerró el stop ya no está abierto
    expect(prompt).toContain('TUS POSICIONES ABIERTAS\nNo tienes posiciones abiertas');
  });

  test('el histórico completo sale en CSV, con una fila por apuesta y la referencia de cada semana', () => {
    const { rounds } = buildSimulationView(sampleRows());
    const lines = buildHistoryCsv(rounds).trimEnd().split('\n');
    const header = lines[0].split(',');
    /** Fila sin comillas → objeto con solo las columnas que llevan algo */
    const record = (line) => Object.fromEntries(line.split(',').map((cell, index) => [header[index], cell]).filter(([, cell]) => cell !== ''));

    expect(lines[0]).toBe(
      'semana,estado,modelo,version_modelo,modelo_elegido,esfuerzo,ticker,direccion,peso,conviccion,orden_entrada,entrada,maximo,minimo,cierre,salida,salida_por,objetivo,stop,mantenida,dia_entrada,dia_salida,sin_orden_pct,dividendo_pct,resultado_bruto_pct,resultado_neto_pct,tesis'
    );
    expect(lines).toHaveLength(1 + 5 + 3); // cinco apuestas y tres filas de referencia
    expect(lines[1]).toBe('2026-12-14,liquidada,Claude,Claude X,,alto,AAA,LARGO,50,6,,100.00,121.00,98.00,110.00,110.00,cierre,125.00,95.00,no,,,,,10.00,10.00,"Tesis de AAA, con coma"');
    expect(record(lines[4])).toEqual({
      semana: '2026-12-14', estado: 'liquidada', modelo: 'S&P 500', ticker: 'SPY', direccion: 'LARGO', peso: '100',
      entrada: '700.00', maximo: '712.00', minimo: '690.00', cierre: '707.00', salida: '707.00', resultado_bruto_pct: '1.00', resultado_neto_pct: '1.00', tesis: 'Referencia',
    });
    expect(lines[7]).toContain('2026-12-28,en curso,Claude,Claude X,,,AAA,LARGO,100,6,,110.00,118.00,109.00,115.50,115.50,cierre');
    // El índice de la tercera semana entra al cierre de la segunda, no a su apertura
    expect(record(lines[8])).toMatchObject({ modelo: 'S&P 500', ticker: 'SPY', entrada: '714.07' });

    // Con la cartera real como referencia, una fila más por semana y todas con las mismas columnas
    const withOwner = buildHistoryCsv(buildSimulationView({ ...sampleRows(), ownerPct: { '2026-12-14': 2, '2026-12-21': -1 } }).rounds).trimEnd().split('\n');
    expect(withOwner).toHaveLength(1 + 5 + 3 + 2);
    expect(record(withOwner[5])).toEqual({ semana: '2026-12-14', estado: 'liquidada', modelo: 'Tú', resultado_bruto_pct: '2.00', resultado_neto_pct: '2.00', tesis: 'Referencia: tu cartera real' });
    expect(new Set(withOwner.map((line) => line.replace(/"[^"]*"/g, 'x').split(',').length))).toEqual(new Set([27]));
  });

  test('el CSV lleva el día de entrada y de salida, el «sin la orden», el modelo elegido y las notas', () => {
    const { rounds } = buildSimulationView({
      now: at('2026-12-20T12:00:00Z'),
      rounds: [settledRound(1, '2026-12-14')],
      entries: [{ ...entryOf(1, 1, 'claude', [['AAA', 'LONG', 100, 120, 95]]), modelVersion: 'Claude X', chosenModel: 'Claude X · máximo', notes: 'Alejar el stop, que saltó por ruido' }],
      prices: [{ roundId: 1, ticker: 'AAA', open: 100, high: 112, low: 93, close: 110, bars: bars([['2026-12-14', 100, 101, 96, 97], ['2026-12-15', 97, 98, 93, 94], ['2026-12-16', 94, 112, 94, 110]]) }],
    });
    const lines = buildHistoryCsv(rounds).trimEnd().split('\n');

    expect(lines[1]).toMatch(/^2026-12-14,liquidada,Claude,Claude X,Claude X · máximo,,AAA,LARGO,100,6,,100\.00,112\.00,93\.00,110\.00,95\.00,stop,120\.00,95\.00,no,2026-12-14,2026-12-15,10\.00,,-5\.00,-5\.47,/);
    expect(lines[2]).toMatch(/^2026-12-14,liquidada,Claude,Claude X,Claude X · máximo,,{19}-5\.00,-5\.47,"Notas del modelo: Alejar el stop, que saltó por ruido"$/);
  });
});
