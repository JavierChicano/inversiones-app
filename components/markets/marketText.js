/**
 * Textos y colores con los que se describe el estado de un mercado. Los comparten el tablero de
 * la página de inicio (components/home) y la barra de navegación (components/markets).
 * Todo va en la hora local del navegador.
 */

import { DAY_MS, formatCountdown } from '@/lib/utils/marketSessions';

/**
 * Color propio de cada mercado: el de su anillo en el reloj y el de su marca en las listas.
 * Va con el mercado, no con su posición: al ocultar alguno, los demás conservan el suyo.
 *
 * Son pasos de las rampas de Tailwind elegidos con el validador de paletas (fondo #09090b,
 * modo oscuro): los cinco del reloj —Tokio, Madrid, Nueva York, divisas y cripto— se distinguen
 * todos entre sí también con daltonismo (ΔE 10,4 en el peor par; 18,1 con visión normal).
 * Fráncfort y Londres solo aparecen en listas, siempre junto a su nombre.
 */
export const MARKET_COLORS = {
  tokyo: '#8b5cf6',
  madrid: '#0ea5e9',
  frankfurt: '#c026d3',
  london: '#0d9488',
  newyork: '#e11d48',
  fx: '#10b981',
  crypto: '#ca8a04',
};

const weekdayFormat = new Intl.DateTimeFormat('es-ES', { weekday: 'short' });
const zonedClockFormats = new Map();

export const pad = (value) => String(value).padStart(2, '0');

/** "16:42" en la hora local del navegador */
export function clock(instant) {
  const date = new Date(instant);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** "10:42" en la zona horaria de un mercado */
export function zonedClock(instant, timeZone) {
  if (!zonedClockFormats.has(timeZone)) {
    zonedClockFormats.set(
      timeZone,
      new Intl.DateTimeFormat('es-ES', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    );
  }
  return zonedClockFormats.get(timeZone).format(instant);
}

const weekday = (instant) => weekdayFormat.format(instant).replace('.', '');
const isSameLocalDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

/** Día de la semana delante de la hora, solo si no es el mismo día que `reference` */
function dayAndClock(instant, reference) {
  return isSameLocalDay(instant, reference) ? clock(instant) : `${weekday(instant)} ${clock(instant)}`;
}

/** "Cierra en 1 h 48 min" / "Abre en 2 d 3 h" */
export function describeChange(market, state, at) {
  if (market.alwaysOpen) return 'Nunca cierra';
  if (state.changesAt === null) return state.isOpen ? 'Abierto' : 'Sin sesión prevista';

  const remaining = formatCountdown(state.changesAt - at);
  return state.isOpen ? `Cierra en ${remaining}` : `Abre en ${remaining}`;
}

/** Versión corta para la barra de navegación: "hasta 17:30" / "abre lun 09:00" */
export function describeNextChange(market, state, at) {
  if (market.alwaysOpen) return 'no cierra';
  if (state.changesAt === null) return state.isOpen ? 'abierto' : 'sin sesión';

  return `${state.isOpen ? 'hasta' : 'abre'} ${dayAndClock(state.changesAt, at)}`;
}

/** Horario, en hora local, de la sesión en curso o de la siguiente */
export function describeHours(market, state, at) {
  if (market.alwaysOpen) return 'Sin horario';
  if (!state.session) return '';

  const [start, end] = state.session;
  // Sesión de varios días (divisas): solo interesa el extremo que queda por delante
  if (end - start >= DAY_MS) {
    return state.isOpen ? `hasta ${dayAndClock(end, at)}` : `desde ${dayAndClock(start, at)}`;
  }
  return `${dayAndClock(start, at)}–${clock(end)}`;
}

/**
 * Lo que tiene de especial el día, en corto, para ponerlo junto al estado en lugar del horario:
 * "Navidad" (el estado ya dice "Festivo"), "Hoy, sesión reducida" o nada.
 */
export function describeSpecialDay(state) {
  if (state.holiday) return state.holiday;
  if (state.earlyClose) return 'Hoy, sesión reducida';
  return '';
}

/** Lo mismo como frase suelta: "Festivo: Navidad", "Hoy, sesión reducida" o nada */
export function describeNote(state) {
  return state.holiday ? `Festivo: ${state.holiday}` : describeSpecialDay(state);
}

/** "Madrid" a partir de la zona horaria del navegador ("Europe/Madrid") */
export function getLocalZoneLabel() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone ? zone.split('/').pop().replaceAll('_', ' ') : '';
  } catch {
    return '';
  }
}

/**
 * Datos de un mercado listos para pintar una fila.
 * @param {object} market - elemento de MARKETS
 * @param {object|null|undefined} state - resultado de getMarketState; sin él (servidor,
 *   hidratación) la fila sale con el nombre y los huecos vacíos
 * @param {number|null} at - instante al que corresponde el estado
 * @returns {{ id: string, name: string, venues: string, color: string, isOpen: boolean|null,
 *   status: string, next: string, change: string, hours: string, special: string, note: string }}
 */
export function buildMarketRow(market, state, at) {
  const row = { id: market.id, name: market.name, venues: market.venues, color: MARKET_COLORS[market.id] };

  if (!state) {
    return { ...row, isOpen: null, status: '', next: '', change: '', hours: '', special: '', note: '' };
  }

  return {
    ...row,
    isOpen: state.isOpen,
    status: state.isOpen ? 'Abierto' : state.holiday ? 'Festivo' : 'Cerrado',
    next: describeNextChange(market, state, at),
    change: describeChange(market, state, at),
    hours: describeHours(market, state, at),
    special: describeSpecialDay(state),
    note: describeNote(state),
  };
}
