/**
 * Sesiones de los mercados que muestran el reloj de la página de inicio (components/home) y la
 * barra de navegación (components/markets).
 * Cálculo puro: dado un instante dice si cada mercado está abierto, cuándo cambia de estado
 * y qué tramos de las próximas 24 horas estará abierto.
 *
 * Tiene en cuenta fines de semana, festivos y sesiones reducidas de cada plaza
 * (lib/utils/marketHolidays.js). Los cierres excepcionales no anunciados quedan fuera.
 */

import { getEarlyClose, getHolidayName, toDateKey } from './marketHolidays.js';

const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;

/** Cuánto se mira hacia delante para encontrar la próxima apertura (cubre fin de semana + festivos) */
const LOOKAHEAD_MS = 8 * DAY_MS;

/** Sesiones de lunes a viernes, en minutos desde la medianoche local del mercado */
function weekdaySessions(sessions) {
  return (weekday) => (weekday >= 1 && weekday <= 5 ? sessions : []);
}

/** Divisas: una única sesión continua del domingo 17:00 al viernes 17:00, hora de Nueva York */
function fxSessions(weekday) {
  if (weekday === 0) return [[17 * 60, 24 * 60]];
  if (weekday === 5) return [[0, 17 * 60]];
  if (weekday === 6) return [];
  return [[0, 24 * 60]];
}

/**
 * Catálogo de mercados, ordenado por la hora a la que abren a lo largo del día.
 *  - `sessionsFor(weekday)`: tramos [apertura, cierre] de ese día (Domingo = 0).
 *  - `calendar`: calendario de festivos (lib/utils/marketHolidays.js).
 *  - `city`: plaza cuya hora local se muestra; divisas y cripto no tienen.
 */
export const MARKETS = [
  {
    id: 'tokyo',
    name: 'Tokio',
    venues: 'TSE',
    city: 'Tokio',
    timeZone: 'Asia/Tokyo',
    calendar: 'tse',
    // Con pausa de mediodía
    sessionsFor: weekdaySessions([
      [9 * 60, 11 * 60 + 30],
      [12 * 60 + 30, 15 * 60 + 30],
    ]),
  },
  {
    id: 'madrid',
    name: 'Madrid',
    venues: 'BME',
    city: 'Madrid',
    timeZone: 'Europe/Madrid',
    calendar: 'bme',
    sessionsFor: weekdaySessions([[9 * 60, 17 * 60 + 30]]),
  },
  {
    id: 'frankfurt',
    name: 'Fráncfort',
    venues: 'Xetra',
    city: 'Fráncfort',
    timeZone: 'Europe/Berlin',
    calendar: 'xetra',
    sessionsFor: weekdaySessions([[9 * 60, 17 * 60 + 30]]),
  },
  {
    id: 'london',
    name: 'Londres',
    venues: 'LSE',
    city: 'Londres',
    timeZone: 'Europe/London',
    calendar: 'lse',
    sessionsFor: weekdaySessions([[8 * 60, 16 * 60 + 30]]),
  },
  {
    id: 'newyork',
    name: 'Nueva York',
    venues: 'NYSE · Nasdaq',
    city: 'Nueva York',
    timeZone: 'America/New_York',
    calendar: 'nyse',
    sessionsFor: weekdaySessions([[9 * 60 + 30, 16 * 60]]),
  },
  {
    id: 'fx',
    name: 'Divisas',
    venues: 'FX · 24/5',
    timeZone: 'America/New_York',
    calendar: 'fx',
    sessionsFor: fxSessions,
  },
  {
    id: 'crypto',
    name: 'Cripto',
    venues: '24/7',
    alwaysOpen: true,
  },
];

export const MARKET_IDS = MARKETS.map((market) => market.id);

/**
 * Mercados del reloj de la página de inicio, del anillo exterior al interior. De Europa solo
 * Madrid: las tres plazas europeas comparten horario y sus arcos se solaparían.
 */
export const DIAL_MARKETS = ['tokyo', 'madrid', 'newyork', 'fx', 'crypto'].map((id) =>
  MARKETS.find((market) => market.id === id)
);

/**
 * Mercados que corresponden a una lista de ids, en el orden del catálogo.
 * @param {string[]|null|undefined} ids - `null`/`undefined` = todos
 * @returns {Array<object>}
 */
export function selectMarkets(ids) {
  if (!Array.isArray(ids)) return MARKETS;
  return MARKETS.filter((market) => ids.includes(market.id));
}

const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const formatters = new Map();

function getFormatter(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(
      timeZone,
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        weekday: 'short',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    );
  }
  return formatters.get(timeZone);
}

/**
 * Fecha y hora de un instante en una zona horaria.
 * @param {number} instant - ms desde epoch
 * @param {string} timeZone - zona IANA
 * @returns {{ year: number, month: number, day: number, weekday: number, minutes: number }}
 */
export function getZonedParts(instant, timeZone) {
  const parts = {};
  for (const part of getFormatter(timeZone).formatToParts(instant)) {
    parts[part.type] = part.value;
  }

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: WEEKDAYS[parts.weekday] ?? 0,
    minutes: (Number(parts.hour) % 24) * 60 + Number(parts.minute),
  };
}

/** Desfase (ms) de la zona respecto a UTC en un instante */
function getOffset(instant, timeZone) {
  const parts = getZonedParts(instant, timeZone);
  const wallClock = Date.UTC(parts.year, parts.month - 1, parts.day, 0, parts.minutes);
  return wallClock - Math.floor(instant / MINUTE_MS) * MINUTE_MS;
}

/**
 * Instante (ms desde epoch) de una hora local de una zona horaria.
 * @param {number} year
 * @param {number} month - 1-12
 * @param {number} day
 * @param {number} minutes - minutos desde la medianoche local (admite 1440 = medianoche siguiente)
 * @param {string} timeZone
 * @returns {number}
 */
export function zonedTimeToInstant(year, month, day, minutes, timeZone) {
  const wallClock = Date.UTC(year, month - 1, day, 0, minutes);
  const firstGuess = wallClock - getOffset(wallClock, timeZone);
  // Segunda pasada: junto a un cambio de hora el desfase del primer intento puede no ser el final
  return wallClock - getOffset(firstGuess, timeZone);
}

/**
 * Tramos de sesión de un mercado en una fecha local suya: vacío si es fin de semana o festivo,
 * y recortados si ese día cierra antes de hora.
 * @param {object} market - elemento de MARKETS
 * @param {string} dateKey - 'YYYY-MM-DD' en la fecha local del mercado
 * @param {number} weekday - Domingo = 0
 * @param {object|null} official - listas oficiales de festivos
 * @returns {Array<[number, number]>} minutos desde la medianoche local
 */
function getSessionsOn(market, dateKey, weekday, official) {
  const sessions = market.sessionsFor(weekday);
  if (sessions.length === 0 || !market.calendar) return sessions;
  if (getHolidayName(market.calendar, dateKey, official) !== null) return [];

  const earlyClose = getEarlyClose(market.calendar, dateKey);
  if (earlyClose === null) return sessions;

  return sessions
    .filter(([open]) => open < earlyClose)
    .map(([open, close]) => [open, Math.min(close, earlyClose)]);
}

/**
 * Tramos en los que un mercado está abierto dentro de [from, to), recortados a esa ventana,
 * ordenados y con los tramos contiguos unidos.
 * @param {object} market - elemento de MARKETS
 * @param {number} from - ms desde epoch
 * @param {number} to - ms desde epoch
 * @param {object|null} [official] - listas oficiales de festivos (lib/services/marketHolidays.service.js)
 * @returns {Array<[number, number]>}
 */
export function getOpenIntervals(market, from, to, official = null) {
  if (to <= from) return [];
  if (market.alwaysOpen) return [[from, to]];

  const intervals = [];
  // Se empieza un día antes: una sesión del día local anterior puede seguir abierta en `from`
  const first = getZonedParts(from - DAY_MS, market.timeZone);
  const days = Math.ceil((to - from) / DAY_MS) + 3;

  for (let i = 0; i < days; i += 1) {
    // Aritmética de calendario en UTC: solo interesa el año/mes/día local del mercado
    const date = new Date(Date.UTC(first.year, first.month - 1, first.day + i));
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();

    for (const [openMinutes, closeMinutes] of getSessionsOn(
      market,
      toDateKey(year, month, day),
      date.getUTCDay(),
      official
    )) {
      const start = Math.max(from, zonedTimeToInstant(year, month, day, openMinutes, market.timeZone));
      const end = Math.min(to, zonedTimeToInstant(year, month, day, closeMinutes, market.timeZone));
      if (end <= start) continue;

      const last = intervals[intervals.length - 1];
      if (last && start <= last[1]) {
        last[1] = Math.max(last[1], end);
      } else {
        intervals.push([start, end]);
      }
    }
  }

  return intervals;
}

/** Parte de cada tramo que cae dentro de [from, to) */
function clipIntervals(intervals, from, to) {
  const clipped = [];
  for (const [start, end] of intervals) {
    const clippedStart = Math.max(start, from);
    const clippedEnd = Math.min(end, to);
    if (clippedEnd > clippedStart) clipped.push([clippedStart, clippedEnd]);
  }
  return clipped;
}

/**
 * Lo que tiene de especial el día local de un mercado en un instante.
 * @returns {{ holiday: string|null, earlyClose: boolean }}
 *   - `holiday`: nombre del festivo si ese día habría sesión y no la hay por ser festivo.
 *   - `earlyClose`: ese día la sesión termina antes de lo habitual.
 */
function getDayNotes(market, at, official) {
  if (!market.calendar) return { holiday: null, earlyClose: false };

  const local = getZonedParts(at, market.timeZone);
  if (market.sessionsFor(local.weekday).length === 0) return { holiday: null, earlyClose: false };

  const dateKey = toDateKey(local.year, local.month, local.day);
  const holiday = getHolidayName(market.calendar, dateKey, official);

  return { holiday, earlyClose: holiday === null && getEarlyClose(market.calendar, dateKey) !== null };
}

/**
 * Estado de un mercado en un instante.
 * @param {object} market - elemento de MARKETS
 * @param {number} at - ms desde epoch
 * @param {object|null} [official] - listas oficiales de festivos
 * @returns {{
 *   isOpen: boolean,
 *   changesAt: number|null,
 *   session: [number, number]|null,
 *   next24h: Array<[number, number]>,
 *   preview: Array<[number, number]>,
 *   holiday: string|null,
 *   earlyClose: boolean,
 * }}
 *   - `changesAt`: cuándo cierra (si está abierto) o abre (si está cerrado). `null` si no cambia.
 *   - `session`: sesión en curso o, si está cerrado, la siguiente. Su inicio puede quedar recortado
 *     a 24 h antes de `at` en sesiones largas (divisas).
 *   - `next24h`: tramos abiertos dentro de [at, at + 24 h), que es lo que dibuja el reloj.
 *   - `preview`: solo si `next24h` está vacío (fin de semana, festivo): los tramos de las 24 horas
 *     siguientes a la próxima apertura, para insinuar dónde caerá esa sesión.
 *   - `holiday`: nombre del festivo si hoy (fecha local del mercado) no hay sesión por serlo.
 *   - `earlyClose`: hoy la sesión termina antes de lo habitual.
 */
export function getMarketState(market, at, official = null) {
  if (market.alwaysOpen) {
    return {
      isOpen: true,
      changesAt: null,
      session: null,
      next24h: [[at, at + DAY_MS]],
      preview: [],
      holiday: null,
      earlyClose: false,
    };
  }

  const horizon = at + LOOKAHEAD_MS;
  const intervals = getOpenIntervals(market, at - DAY_MS, horizon, official);
  const current = intervals.find(([start, end]) => start <= at && at < end) ?? null;
  const upcoming = intervals.find(([start]) => start > at) ?? null;
  const session = current ?? upcoming;

  let changesAt = null;
  if (current) {
    changesAt = current[1] < horizon ? current[1] : null;
  } else if (upcoming) {
    changesAt = upcoming[0];
  }

  const next24h = clipIntervals(intervals, at, at + DAY_MS);
  const preview =
    next24h.length === 0 && upcoming ? clipIntervals(intervals, upcoming[0], upcoming[0] + DAY_MS) : [];

  return { isOpen: current !== null, changesAt, session, next24h, preview, ...getDayNotes(market, at, official) };
}

/**
 * Tiempo restante en texto: "menos de 1 min", "45 min", "2 h 5 min", "3 d 4 h".
 * @param {number} ms
 * @returns {string}
 */
export function formatCountdown(ms) {
  const totalMinutes = Math.floor(Math.max(0, Number(ms) || 0) / MINUTE_MS);
  if (totalMinutes < 1) return 'menos de 1 min';

  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  if (hours > 0) return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  return `${minutes} min`;
}
