/**
 * Texto que se le pasa cada semana a un modelo y exportación del histórico.
 *
 * El prompt es autosuficiente: se pega en una conversación nueva y lleva dentro las reglas, las
 * fechas de la semana, el historial del propio modelo (sus apuestas anteriores con la entrada, el
 * máximo, el mínimo y el cierre de cada activo) y las posiciones que tiene abiertas, por si quiere
 * mantenerlas. Así el modelo no depende de lo que recuerde de otras semanas y todos reciben
 * exactamente lo mismo, salvo su historial: ninguno ve lo que hicieron los demás.
 *
 * Cualquier cambio en lo que el modelo lee obliga a subir PROMPT_VERSION (lib/simulation/rules.js).
 */

import {
  BENCHMARK,
  COMMISSION_RATE,
  HISTORY_WEEKS_IN_PROMPT,
  INITIAL_CAPITAL,
  MAX_THESIS_LENGTH,
  MODELS,
  OWNER,
} from './rules.js';
import { addDays } from './week.js';

const longDate = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayAndMonth = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

const toDate = (dateKey) => new Date(`${dateKey}T00:00:00Z`);
const spanishNumber = (value, decimals = 2) =>
  value.toLocaleString('es-ES', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: 'always' });
const signedPercent = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${spanishNumber(Math.abs(value))} %`;

/** Números del CSV: punto decimal y sin separador de miles, que es lo que leen bien los modelos */
function csvNumber(value, decimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return value.toFixed(Math.abs(value) < 1 && decimals === 2 ? 4 : decimals);
}

const csvWeight = (value) => (Number.isFinite(value) ? String(Number(value.toFixed(2))) : '');

const csvPercent = (value) => (value === null || value === undefined || !Number.isFinite(value) ? '' : value.toFixed(2));

function csvText(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const directionWord = (direction) => (direction === 'SHORT' ? 'CORTO' : 'LARGO');

/** Cómo acabó la apuesta: por una de sus órdenes, al cierre o sin llegar a entrar */
function exitWord(bet) {
  if (bet.filled === null || bet.filled === undefined) return '';
  if (!bet.filled) return 'sin_entrar';
  return { stop: 'stop', target: 'objetivo' }[bet.exitReason] ?? 'cierre';
}

/** ¿Venía la posición de la semana anterior? Entera, en parte (se amplió) o nada */
function carriedWord(bet) {
  if (bet.filled === null || bet.filled === undefined) return '';
  if (!(bet.carriedPct > 0)) return 'no';
  return bet.carriedPct >= 99.5 ? 'si' : 'parte';
}

/** Días de lunes a viernes de esa semana en los que no hay bolsa, ya redactados */
function closedDays(week) {
  const closed = [0, 1, 2, 3, 4].map((offset) => addDays(week.weekStart, offset)).filter((day) => !week.sessions.includes(day));
  if (closed.length === 0) return '';
  const names = closed.map((day) => `el ${dayAndMonth.format(toDate(day))}`);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
  return ` Esta semana no hay bolsa ${list}.`;
}

const OWN_HISTORY_HEADER =
  'semana,ticker,direccion,peso,conviccion,orden_entrada,entrada,maximo,minimo,cierre,salida,salida_por,objetivo,stop,mantenida,resultado_neto_pct';

function ownHistoryRow(round, bet) {
  return [
    round.weekStart,
    bet.ticker,
    directionWord(bet.direction),
    csvWeight(bet.weight),
    bet.conviction,
    csvNumber(bet.entryLimit),
    csvNumber(bet.entry),
    csvNumber(bet.high),
    csvNumber(bet.low),
    csvNumber(bet.close),
    csvNumber(bet.exit),
    exitWord(bet),
    csvNumber(bet.target),
    csvNumber(bet.stop),
    carriedWord(bet),
    csvPercent(bet.netPct),
  ].join(',');
}

/** Lo que el modelo tiene abierto al empezar la semana: solo si jugó la semana justo anterior */
function holdingsSection(week, last) {
  const nothing = 'No tienes posiciones abiertas: todo lo que elijas se compra en la apertura.';
  if (!last || addDays(last.round.weekStart, 7) !== week.weekStart || last.entry.holdings.length === 0) return nothing;

  return [
    `Al cierre del ${longDate.format(toDate(last.round.lastSession))} tenías estas posiciones abiertas. Las que repitas en la misma dirección se mantienen (regla 7); las demás se venden a ese cierre. «peso_actual» es lo que pesa cada una ahora en tu cartera: con ese mismo peso no se compra ni se vende nada.`,
    '',
    '```csv',
    'ticker,direccion,precio_cierre,valor,peso_actual',
    ...last.entry.holdings.map((holding) =>
      [holding.ticker, directionWord(holding.direction), csvNumber(holding.price), csvNumber(holding.value), csvPercent(holding.sharePct)].join(',')
    ),
    '```',
  ].join('\n');
}

function historySection(modelKey, rounds, week) {
  const played = rounds
    .filter((round) => round.status === 'settled')
    .map((round) => ({ round, entry: round.entries.find((entry) => entry.model === modelKey) }))
    .filter(({ entry }) => entry);

  if (played.length === 0) {
    return `Es tu primera semana. Empiezas con ${spanishNumber(INITIAL_CAPITAL)} $ ficticios y sin posiciones abiertas.`;
  }

  const last = played[played.length - 1];
  const capital = last.entry.capitalAfter ?? INITIAL_CAPITAL;
  const benchmarkGrowth = played.reduce((growth, { round }) => growth * (1 + (round.benchmark?.pct ?? 0) / 100), 1);
  const shown = played.slice(-HISTORY_WEEKS_IN_PROMPT);

  const weeks = shown.map(({ round, entry }) => {
    const reference = round.benchmark?.pct === null || round.benchmark?.pct === undefined ? '' : `; ${BENCHMARK.name} ${signedPercent(round.benchmark.pct)}`;
    return `- ${round.weekStart}: ${signedPercent(entry.netPct ?? 0)}${reference}`;
  });

  return [
    `Empezaste con ${spanishNumber(INITIAL_CAPITAL)} $ ficticios y ahora tienes ${spanishNumber(capital)} $ (${signedPercent((capital / INITIAL_CAPITAL - 1) * 100)}) tras ${played.length} ${played.length === 1 ? 'semana' : 'semanas'}, contando como vendido todo lo que tienes. En esas mismas semanas el ${BENCHMARK.name} hizo ${signedPercent((benchmarkGrowth - 1) * 100)}.`,
    '',
    played.length > shown.length ? `Tus últimas ${shown.length} semanas (resultado neto de la semana):` : 'Tus semanas (resultado neto de la semana):',
    ...weeks,
    '',
    'Tus apuestas de esas semanas, en CSV. Cada semana se identifica por su lunes. Los precios van en dólares: «orden_entrada» es el precio de entrada que fijaste, si fijaste alguno; «entrada» es el precio al que entraste de verdad (vacío si la orden no llegó a ejecutarse), o el cierre anterior si ya tenías la posición («mantenida»); «maximo», «minimo» y «cierre» son los de toda la semana; «salida» es el precio al que se cerró y «salida_por» dice cómo: stop, objetivo, cierre de la semana o sin_entrar. «resultado_neto_pct» ya descuenta comisiones y se mide sobre el capital que le diste a esa apuesta.',
    '',
    '```csv',
    OWN_HISTORY_HEADER,
    ...shown.flatMap(({ round, entry }) => entry.bets.map((bet) => ownHistoryRow(round, bet))),
    '```',
    '',
    'TUS POSICIONES ABIERTAS',
    holdingsSection(week, last),
  ].join('\n');
}

/**
 * Prompt de una semana para un modelo.
 * @param {{ modelKey: string, week: { weekStart: string, sessions: string[], firstSession: string, lastSession: string },
 *   rounds: object[], commissionRate?: number }} input - `rounds` es la vista de buildSimulationView
 * @returns {string}
 */
export function buildPrompt({ modelKey, week, rounds, commissionRate = COMMISSION_RATE }) {
  const commission = `${spanishNumber(commissionRate * 100)} %`;

  return [
    'Eres un gestor de swing trading semanal y participas en una simulación con dinero ficticio. Cada semana decides tu cartera, no se toca hasta el cierre de la semana y se mide tu resultado.',
    '',
    'LA SEMANA',
    `- Entrada: apertura de Wall Street del ${longDate.format(toDate(week.firstSession))}.`,
    `- Salida: cierre de Wall Street del ${longDate.format(toDate(week.lastSession))}.${closedDays(week)}`,
    '- Entre la entrada y la salida no puedes cambiar nada: solo actúan las órdenes que dejes fijadas (entrada, stop y objetivo).',
    '',
    'EL ENCARGO',
    'Elige las acciones o ETF que coticen en EE. UU. (NYSE o Nasdaq) que quieras y una dirección para cada uno. Tú decides cuántos: uno solo o varios, sin límite.',
    '',
    'REGLAS',
    '1. Una sola dirección por activo: LARGO (ganas si sube) o CORTO (ganas si baja). Sin condiciones del tipo «si sube, compra».',
    '2. Reparte el 100 % de tu capital entre tus elecciones. Los pesos deben sumar 100.',
    '3. Sin apalancamiento. Solo acciones y ETF de EE. UU.: para criptomonedas, materias primas, índices u otros países, usa un ETF que cotice en EE. UU.',
    `4. Cada compra y cada venta paga un ${commission} de comisión sobre el importe que se opera.`,
    '5. «entrada» es opcional. Con null entras en la apertura de la primera sesión. Con un precio es una orden limitada, válida toda la semana: en un LARGO se compra cuando el precio baja hasta ahí y en un CORTO se vende cuando sube hasta ahí (o a la apertura de la sesión, si abre ya más allá). Si el precio no llega, esa parte de tu capital se queda sin invertir esa semana y no paga comisión.',
    '6. «stop» y «objetivo» también son órdenes reales, y opcionales: cuando el precio alcanza uno de los dos, la posición se cierra a ese precio (o a la apertura de la sesión, si abre ya más allá) y ese dinero se queda sin invertir hasta la semana siguiente. Sin ellos, la posición llega al cierre de la semana. Si en un mismo día se alcanzan varias de tus órdenes, se mira el precio minuto a minuto para saber cuál fue antes; solo si coinciden en el mismo minuto cuenta lo peor para ti: el stop antes que el objetivo, y el objetivo no vale en el minuto en que entras.',
    '7. Al cierre de la semana se vende lo que no repitas la semana siguiente. Si repites un activo en la misma dirección, la posición sigue abierta: no se vende ni se vuelve a comprar, no paga comisiones y conserva su precio de cierre, así que lo que pase el fin de semana también cuenta. Si le cambias el peso, solo se compra o se vende la diferencia, y «entrada» solo afecta a lo que compres de más.',
    '8. Busca en internet la información actual que necesites (noticias, resultados, datos macro, calendario de la semana). No me hagas preguntas: decide con lo que tengas.',
    '',
    'TU HISTORIAL',
    historySection(modelKey, rounds, week),
    '',
    'FORMATO DE LA RESPUESTA',
    'Responde únicamente con un bloque de código JSON con esta forma, sin texto antes ni después. Un programa lo va a leer tal cual:',
    '',
    '```json',
    '{',
    '  "modelo": "tu nombre y versión exacta",',
    '  "esfuerzo": "tu nivel de razonamiento en esta respuesta, o null",',
    '  "apuestas": [',
    '    {',
    '      "ticker": "NVDA",',
    '      "direccion": "LARGO",',
    '      "peso": 60,',
    '      "conviccion": 7,',
    '      "entrada": null,',
    '      "objetivo": 195.00,',
    '      "stop": 176.00,',
    '      "tesis": "El motivo concreto de esta semana."',
    '    }',
    '  ]',
    '}',
    '```',
    '',
    '- «modelo»: el nombre y la versión exacta del modelo que eres.',
    '- «esfuerzo»: el nivel de razonamiento o de esfuerzo con el que estás respondiendo (por ejemplo «alto» o «pensamiento extendido»); null si no tienes esa opción o no lo sabes.',
    '- «ticker»: el símbolo tal como cotiza en EE. UU.',
    '- «direccion»: LARGO o CORTO.',
    '- «peso»: porcentaje de tu capital; entre todas suman 100.',
    '- «conviccion»: entero de 1 a 10.',
    '- «entrada»: precio en dólares al que quieres entrar, o null para entrar en la apertura.',
    '- «objetivo» y «stop»: precios en dólares a los que se cierra la posición; null si no quieres fijarlos.',
    '- Los precios van con punto decimal y en orden: en un LARGO, stop < entrada < objetivo; en un CORTO, al revés.',
    `- «tesis»: el catalizador concreto de esta semana, en ${MAX_THESIS_LENGTH} caracteres como mucho.`,
    'El ejemplo solo enseña el formato, con una apuesta: añade a la lista «apuestas» una por cada activo que elijas.',
  ].join('\n');
}

const HISTORY_HEADER = [
  'semana',
  'estado',
  'modelo',
  'version_modelo',
  'esfuerzo',
  'ticker',
  'direccion',
  'peso',
  'conviccion',
  'orden_entrada',
  'entrada',
  'maximo',
  'minimo',
  'cierre',
  'salida',
  'salida_por',
  'objetivo',
  'stop',
  'mantenida',
  'resultado_bruto_pct',
  'resultado_neto_pct',
  'tesis',
].join(',');

const STATUS_WORDS = { open: 'sin empezar', running: 'en curso', closing: 'en curso', settled: 'liquidada' };

/**
 * Histórico completo en CSV: una fila por apuesta, más una por semana con cada referencia (el
 * índice y la cartera real). Sirve para guardarlo fuera o para dárselo a un modelo como contexto.
 * @param {object[]} rounds - vista de buildSimulationView
 * @returns {string}
 */
export function buildHistoryCsv(rounds) {
  const modelName = new Map(MODELS.map((model) => [model.key, model.name]));
  const lines = [HISTORY_HEADER];

  for (const round of rounds) {
    const status = STATUS_WORDS[round.status] ?? round.status;

    for (const entry of round.entries) {
      for (const bet of entry.bets) {
        lines.push(
          [
            round.weekStart,
            status,
            csvText(modelName.get(entry.model) ?? entry.model),
            csvText(entry.modelVersion),
            csvText(entry.modelEffort),
            bet.ticker,
            directionWord(bet.direction),
            csvWeight(bet.weight),
            bet.conviction,
            csvNumber(bet.entryLimit),
            csvNumber(bet.entry),
            csvNumber(bet.high),
            csvNumber(bet.low),
            csvNumber(bet.close),
            csvNumber(bet.exit),
            exitWord(bet),
            csvNumber(bet.target),
            csvNumber(bet.stop),
            carriedWord(bet),
            csvPercent(bet.grossPct),
            csvPercent(bet.netPct),
            csvText(bet.thesis),
          ].join(',')
        );
      }
    }

    if (round.benchmark) {
      const { ticker, entry, high, low, close, pct } = round.benchmark;
      lines.push(
        [round.weekStart, status, csvText(BENCHMARK.name), '', '', ticker, 'LARGO', '100', '', '', csvNumber(entry), csvNumber(high), csvNumber(low), csvNumber(close), csvNumber(close), '', '', '', '', csvPercent(pct), csvPercent(pct), 'Referencia'].join(',')
      );
    }

    if (round.owner) {
      const pct = csvPercent(round.owner.pct);
      lines.push([round.weekStart, status, csvText(OWNER.name), '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', pct, pct, 'Referencia: tu cartera real'].join(','));
    }
  }

  return `${lines.join('\n')}\n`;
}
