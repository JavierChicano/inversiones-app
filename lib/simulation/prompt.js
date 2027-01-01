/**
 * Texto que se le pasa cada semana a un modelo y exportación del histórico.
 *
 * El prompt es autosuficiente: se pega en una conversación nueva y lleva dentro las reglas, las
 * fechas de la semana, el historial del propio modelo y las posiciones que tiene abiertas, por si
 * quiere mantenerlas. Así el modelo no depende de lo que recuerde de otras semanas y todos reciben
 * exactamente lo mismo, salvo su historial: ninguno ve lo que hicieron los demás.
 *
 * El historial va en dos niveles. Las semanas más recientes, apuesta a apuesta: su tesis, sus
 * órdenes, el día en que entró y salió, y cómo habría acabado sin la orden que la cerró; así puede
 * juzgar si falló la idea o la ejecución. Las anteriores, en una tabla compacta. Y sus notas: lo
 * que él mismo se dejó escrito, que es lo único que conserva de una conversación a la siguiente.
 *
 * Cualquier cambio en lo que el modelo lee obliga a subir PROMPT_VERSION (lib/simulation/rules.js).
 */

import {
  BENCHMARK,
  COMMISSION_RATE,
  DETAILED_WEEKS_IN_PROMPT,
  HISTORY_WEEKS_IN_PROMPT,
  INITIAL_CAPITAL,
  MAX_NOTES_LENGTH,
  MAX_THESIS_LENGTH,
  MODELS,
  NOTES_IN_PROMPT,
  OWNER,
} from './rules.js';
import { addDays } from './week.js';

const longDate = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayAndMonth = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const weekdayAndDay = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', timeZone: 'UTC' });

const toDate = (dateKey) => new Date(`${dateKey}T00:00:00Z`);
const spanishNumber = (value, decimals = 2) =>
  value.toLocaleString('es-ES', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: 'always' });
const signedPercent = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${spanishNumber(Math.abs(value))} %`;

/** '2026-12-28' → "lunes 28": el día de una semana que ya se sabe cuál es */
const shortDay = (dateKey) => weekdayAndDay.format(toDate(dateKey)).replace(',', '');

/** Números del CSV: punto decimal y sin separador de miles, que es lo que leen bien los modelos */
function csvNumber(value, decimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return value.toFixed(Math.abs(value) < 1 && decimals === 2 ? 4 : decimals);
}

const csvWeight = (value) => (Number.isFinite(value) ? String(Number(value.toFixed(2))) : '');

const csvPercent = (value) => (value === null || value === undefined || !Number.isFinite(value) ? '' : value.toFixed(2));

/** Porcentaje o puntos con su signo, en el mismo formato que el CSV: "+3.53", "-2.60" */
const signedData = (value) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`;

const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

function csvText(value) {
  const text = oneLine(value);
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

const hasDividend = (bet) => Number.isFinite(bet.dividendPct) && Math.abs(bet.dividendPct) >= 0.005;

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

/** Cómo entró y cómo salió una apuesta, en una frase */
function betCourse(bet) {
  if (bet.filled === null || bet.filled === undefined) return 'Sin precio esa semana: ese capital quedó sin invertir.';
  if (!bet.filled) return `No entraste: el precio no llegó a ${csvNumber(bet.entryLimit)} y ese capital quedó sin invertir.`;

  const on = (date) => (date ? ` el ${shortDay(date)}` : '');
  const entered =
    bet.carriedPct >= 99.5
      ? `La mantenías de la semana anterior: partías de su cierre, ${csvNumber(bet.entry)}.`
      : bet.carriedPct > 0
        ? bet.fillDate
          ? `Ya tenías una parte y compraste más${on(bet.fillDate)}: tu precio medio fue ${csvNumber(bet.entry)}.`
          : `Ya tenías una parte y la orden para ampliarla no se ejecutó: partías de ${csvNumber(bet.entry)}.`
        : `Entraste${on(bet.fillDate)} a ${csvNumber(bet.entry)}.`;
  const left = bet.exitReason
    ? `Saliste${on(bet.exitDate)} a ${csvNumber(bet.exit)} por el ${bet.exitReason === 'stop' ? 'stop' : 'objetivo'}.`
    : `Seguía abierta al cierre de la semana, a ${csvNumber(bet.close)}.`;

  return `${entered} ${left}`;
}

/** Una apuesta contada: qué pensaba, qué órdenes puso, qué pasó y cómo acabó */
function betStory(bet) {
  const orders = [
    bet.entryLimit && `entrada ${csvNumber(bet.entryLimit)}`,
    bet.stop && `stop ${csvNumber(bet.stop)}`,
    bet.target && `objetivo ${csvNumber(bet.target)}`,
  ].filter(Boolean);
  const lines = [
    `- ${bet.ticker} · ${directionWord(bet.direction)} · peso ${csvWeight(bet.weight)} · convicción ${bet.conviction}`,
    `  Tu tesis: «${oneLine(bet.thesis)}»`,
    `  Órdenes: ${orders.length > 0 ? orders.join(' · ') : 'ninguna'}`,
    `  ${betCourse(bet)}`,
  ];

  if (Number.isFinite(bet.close)) lines.push(`  Semana: máximo ${csvNumber(bet.high)} · mínimo ${csvNumber(bet.low)} · cierre ${csvNumber(bet.close)}`);
  if (Number.isFinite(bet.netPct)) {
    // Lo que habría pasado sin la orden no lleva comisiones: el resultado real se da también así, para comparar lo mismo
    const closedByOrder = bet.exitReason && Number.isFinite(bet.withoutExitPct) && Number.isFinite(bet.grossPct);
    const gross = closedByOrder ? ` (${signedData(bet.grossPct)} % antes de comisiones)` : '';
    const withoutOrder = closedByOrder ? ` Sin esa orden habría acabado la semana en ${signedData(bet.withoutExitPct)} %, también antes de comisiones.` : '';
    const dividend = hasDividend(bet) ? ` Incluye ${signedData(bet.dividendPct)} % de dividendos.` : '';
    lines.push(`  Resultado: ${signedData(bet.netPct)} % neto${gross}.${withoutOrder}${dividend}`);
  }
  return lines;
}

/** Una semana contada: su resultado, lo que se fue en comisiones, lo que hicieron las órdenes y sus apuestas */
function weekStory(round, entry) {
  const parts = [`Semana ${round.weekStart}: ${signedData(entry.netPct ?? 0)} %`];
  if (Number.isFinite(round.benchmark?.pct)) parts.push(`${BENCHMARK.name} ${signedData(round.benchmark.pct)} %`);
  if (Number.isFinite(entry.feesPct)) {
    const rotation = entry.rotationPct >= 0.005 ? ` (${entry.rotationPct.toFixed(2)} por vender lo que no repetiste)` : '';
    parts.push(`comisiones ${entry.feesPct >= 0.005 ? '-' : ''}${entry.feesPct.toFixed(2)} pt${rotation}`);
  }
  if (Number.isFinite(entry.ordersPct)) parts.push(`tus órdenes ${signedData(entry.ordersPct)} pt`);

  return [parts.join(' · '), ...entry.bets.flatMap(betStory)];
}

/** Lo que el modelo tiene abierto al empezar la semana: solo si jugó la semana justo anterior */
function holdingsSection(week, last) {
  const nothing = 'No tienes posiciones abiertas: todo lo que elijas se compra en la apertura.';
  if (!last || addDays(last.round.weekStart, 7) !== week.weekStart || last.entry.holdings.length === 0) return nothing;

  return [
    `Al cierre del ${longDate.format(toDate(last.round.lastSession))} tenías estas posiciones abiertas. Las que repitas en la misma dirección se mantienen (regla 7); las demás se venden a ese cierre y pagan su comisión esta semana. «peso_actual» es lo que pesa cada una ahora en tu cartera: con ese mismo peso no se compra ni se vende nada.`,
    '',
    '```csv',
    'ticker,direccion,precio_cierre,valor,peso_actual',
    ...last.entry.holdings.map((holding) =>
      [holding.ticker, directionWord(holding.direction), csvNumber(holding.price), csvNumber(holding.value), csvPercent(holding.sharePct)].join(',')
    ),
    '```',
  ].join('\n');
}

/** Lo que el propio modelo se dejó escrito en sus últimas semanas */
function notesSection(played) {
  const notes = played.filter(({ entry }) => entry.notes).slice(-NOTES_IN_PROMPT);
  if (notes.length === 0) return 'Todavía no te has dejado ninguna nota.';

  return ['Lo que te dejaste escrito en semanas anteriores:', ...notes.map(({ round, entry }) => `- ${round.weekStart}: «${oneLine(entry.notes)}»`)].join('\n');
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
  const detailed = shown.slice(-DETAILED_WEEKS_IN_PROMPT);
  const compact = shown.slice(0, shown.length - detailed.length);

  const weeks = shown.map(({ round, entry }) => {
    const reference = round.benchmark?.pct === null || round.benchmark?.pct === undefined ? '' : `; ${BENCHMARK.name} ${signedPercent(round.benchmark.pct)}`;
    return `- ${round.weekStart}: ${signedPercent(entry.netPct ?? 0)}${reference}`;
  });

  return [
    `Empezaste con ${spanishNumber(INITIAL_CAPITAL)} $ ficticios y ahora tienes ${spanishNumber(capital)} $ (${signedPercent((capital / INITIAL_CAPITAL - 1) * 100)}) tras ${played.length} ${played.length === 1 ? 'semana' : 'semanas'}, con lo que sigue abierto valorado a su último cierre. En esas mismas semanas el ${BENCHMARK.name} hizo ${signedPercent((benchmarkGrowth - 1) * 100)}.`,
    '',
    played.length > shown.length ? `Tus últimas ${shown.length} semanas (resultado neto de la semana):` : 'Tus semanas (resultado neto de la semana):',
    ...weeks,
    '',
    `${detailed.length === 1 ? 'Tu última semana' : `Tus últimas ${detailed.length} semanas`}, apuesta a apuesta. Cada semana se identifica por su lunes. Los precios van en dólares y los números con punto decimal. «Sin esa orden» es cómo habría acabado la apuesta al cierre de la semana si el stop o el objetivo no la hubiera cerrado. «comisiones» y «tus órdenes» van en puntos sobre tu capital de esa semana: lo que pagaste, y lo que tus precios de entrada, stops y objetivos sumaron o restaron frente a jugar esas mismas apuestas sin ninguna orden.`,
    ...detailed.flatMap(({ round, entry }) => ['', ...weekStory(round, entry)]),
    ...(compact.length === 0
      ? []
      : [
          '',
          'Tus semanas anteriores, resumidas en CSV: «orden_entrada» es el precio de entrada que fijaste, si fijaste alguno; «entrada» es el precio al que entraste de verdad (vacío si la orden no llegó a ejecutarse), o el cierre anterior si ya tenías la posición («mantenida»); «maximo», «minimo» y «cierre» son los de toda la semana; «salida» es el precio al que se cerró o, si seguía abierta, el cierre, y «salida_por» dice cómo: stop, objetivo, cierre de la semana o sin_entrar. «resultado_neto_pct» ya descuenta comisiones y se mide sobre el capital que le diste a esa apuesta.',
          '',
          '```csv',
          OWN_HISTORY_HEADER,
          ...compact.flatMap(({ round, entry }) => entry.bets.map((bet) => ownHistoryRow(round, bet))),
          '```',
        ]),
    '',
    'TUS NOTAS',
    notesSection(played),
    'Usa tu historial y tus notas para corregir lo que se repite, no para reaccionar a una sola semana.',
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
  const roundTrip = `${spanishNumber(commissionRate * 200, 1)} %`;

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
    `4. Cada compra y cada venta paga un ${commission} de comisión sobre el importe que se opera. Cambiar toda la cartera cuesta alrededor de un ${roundTrip} cada semana; lo que mantienes no paga.`,
    '5. «entrada» es opcional. Con null entras en la apertura de la primera sesión. Con un precio es una orden limitada, válida toda la semana: en un LARGO se compra cuando el precio baja hasta ahí y en un CORTO se vende cuando sube hasta ahí (o a la apertura de la sesión, si abre ya más allá). Si el precio no llega, esa parte de tu capital se queda sin invertir esa semana y no paga comisión. Pon un precio solo si prefieres quedarte fuera antes que entrar a otro: con null entras seguro.',
    '6. «stop» y «objetivo» también son órdenes reales, y opcionales: cuando el precio alcanza uno de los dos, la posición se cierra a ese precio (o a la apertura de la sesión, si abre ya más allá) y ese dinero se queda sin invertir hasta la semana siguiente. Sin ellos, la posición llega al cierre de la semana. Si en un mismo día se alcanzan varias de tus órdenes, se mira el precio minuto a minuto para saber cuál fue antes; solo si coinciden en el mismo minuto cuenta lo peor para ti: el stop antes que el objetivo, y el objetivo no vale en el minuto en que entras.',
    '7. Al cierre de la semana no se vende nada: lo que sigue abierto se valora a ese precio. Al empezar la semana siguiente se vende, a ese mismo cierre, lo que no repitas, y esa venta paga su comisión en la semana nueva. Si repites un activo en la misma dirección, la posición sigue abierta: no se vende ni se vuelve a comprar, no paga comisiones y conserva su precio de cierre, así que lo que pase el fin de semana también cuenta. Si le cambias el peso, solo se compra o se vende la diferencia, y «entrada» solo afecta a lo que compres de más.',
    '8. Los dividendos cuentan: un LARGO cobra el dividendo si tenía la posición antes del día en que el activo empieza a cotizar sin él, y un CORTO lo paga.',
    '9. Busca en internet la información actual que necesites (noticias, resultados, datos macro, calendario de la semana). No me hagas preguntas: decide con lo que tengas.',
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
    '  "notas": "lo que quieres recordar la semana que viene, o null",',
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
    `- «notas»: lo que quieras dejarte dicho para la semana que viene: qué has aprendido de tu historial, qué vas a hacer distinto, qué quieres vigilar. Cada semana es una conversación nueva y esto es lo único que conservarás de esta. ${MAX_NOTES_LENGTH} caracteres como mucho; null si no tienes nada que apuntar.`,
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

const HISTORY_COLUMNS = [
  'semana',
  'estado',
  'modelo',
  'version_modelo',
  'modelo_elegido',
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
  'dia_entrada',
  'dia_salida',
  'sin_orden_pct',
  'dividendo_pct',
  'resultado_bruto_pct',
  'resultado_neto_pct',
  'tesis',
];

/** Una fila del histórico: las columnas que no se dan van vacías */
const historyRow = (cells) => HISTORY_COLUMNS.map((column) => cells[column] ?? '').join(',');

const STATUS_WORDS = { open: 'sin empezar', running: 'en curso', closing: 'en curso', settled: 'liquidada' };

/**
 * Histórico completo en CSV: una fila por apuesta, una por las notas de cada modelo y una por
 * semana con cada referencia (el índice y la cartera real). Sirve para guardarlo fuera o para
 * dárselo a un modelo como contexto.
 * @param {object[]} rounds - vista de buildSimulationView
 * @returns {string}
 */
export function buildHistoryCsv(rounds) {
  const modelName = new Map(MODELS.map((model) => [model.key, model.name]));
  const lines = [HISTORY_COLUMNS.join(',')];

  for (const round of rounds) {
    const week = { semana: round.weekStart, estado: STATUS_WORDS[round.status] ?? round.status };

    for (const entry of round.entries) {
      const who = {
        ...week,
        modelo: csvText(modelName.get(entry.model) ?? entry.model),
        version_modelo: csvText(entry.modelVersion),
        modelo_elegido: csvText(entry.chosenModel),
        esfuerzo: csvText(entry.modelEffort),
      };

      for (const bet of entry.bets) {
        lines.push(
          historyRow({
            ...who,
            ticker: bet.ticker,
            direccion: directionWord(bet.direction),
            peso: csvWeight(bet.weight),
            conviccion: bet.conviction,
            orden_entrada: csvNumber(bet.entryLimit),
            entrada: csvNumber(bet.entry),
            maximo: csvNumber(bet.high),
            minimo: csvNumber(bet.low),
            cierre: csvNumber(bet.close),
            salida: csvNumber(bet.exit),
            salida_por: exitWord(bet),
            objetivo: csvNumber(bet.target),
            stop: csvNumber(bet.stop),
            mantenida: carriedWord(bet),
            dia_entrada: bet.fillDate ?? '',
            dia_salida: bet.exitDate ?? '',
            sin_orden_pct: csvPercent(bet.withoutExitPct),
            dividendo_pct: hasDividend(bet) ? csvPercent(bet.dividendPct) : '',
            resultado_bruto_pct: csvPercent(bet.grossPct),
            resultado_neto_pct: csvPercent(bet.netPct),
            tesis: csvText(bet.thesis),
          })
        );
      }

      if (entry.notes) lines.push(historyRow({ ...who, resultado_bruto_pct: csvPercent(entry.grossPct), resultado_neto_pct: csvPercent(entry.netPct), tesis: csvText(`Notas del modelo: ${entry.notes}`) }));
    }

    if (round.benchmark) {
      const { ticker, entry, high, low, close, pct } = round.benchmark;
      lines.push(
        historyRow({
          ...week,
          modelo: csvText(BENCHMARK.name),
          ticker,
          direccion: 'LARGO',
          peso: '100',
          entrada: csvNumber(entry),
          maximo: csvNumber(high),
          minimo: csvNumber(low),
          cierre: csvNumber(close),
          salida: csvNumber(close),
          resultado_bruto_pct: csvPercent(pct),
          resultado_neto_pct: csvPercent(pct),
          tesis: 'Referencia',
        })
      );
    }

    if (round.owner) {
      const pct = csvPercent(round.owner.pct);
      lines.push(historyRow({ ...week, modelo: csvText(OWNER.name), resultado_bruto_pct: pct, resultado_neto_pct: pct, tesis: 'Referencia: tu cartera real' }));
    }
  }

  return `${lines.join('\n')}\n`;
}
