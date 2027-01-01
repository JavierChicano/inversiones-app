/** Textos y formatos compartidos por los bloques de «Simulación IA». */

const dayMonth = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekdayDay = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const localMoment = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const toDate = (dateKey) => new Date(`${dateKey}T00:00:00Z`);

/** '2026-12-28' → "28 dic" */
export function formatDay(dateKey) {
  return dayMonth.format(toDate(dateKey));
}

/** '2026-12-28' → "lunes, 28 dic" */
export function formatWeekday(dateKey) {
  return weekdayDay.format(toDate(dateKey));
}

const shortWeekday = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });

/** '2026-12-29' → "mar 29": el día de una semana que ya se sabe cuál es */
export function formatShortWeekday(dateKey) {
  return shortWeekday.format(toDate(dateKey)).replace(',', '');
}

/** Sesiones de una semana: "28–31 dic", o "28 dic – 1 ene" si cambia el mes */
export function formatWeekRange(firstSession, lastSession) {
  if (firstSession.slice(0, 7) === lastSession.slice(0, 7)) {
    return `${Number(firstSession.slice(8))}–${formatDay(lastSession)}`;
  }
  return `${formatDay(firstSession)} – ${formatDay(lastSession)}`;
}

/** Instante en la hora local de quien mira: "lunes 28, 15:30" */
export function formatMoment(iso) {
  return localMoment.format(new Date(iso));
}

const shortMoment = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Instante en la hora local de quien mira, en corto: "dom 27, 19:53" */
export function formatShortMoment(iso) {
  return shortMoment.format(new Date(iso));
}

const weightFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });

/** Peso de una apuesta: "60 %", "12,5 %" (sin redondear a entero: con muchos activos hay decimales) */
export function formatWeight(weight) {
  return `${weightFormat.format(weight)}\u00a0%`;
}

/** Color de un resultado: verde, rojo o neutro si es cero o no hay dato */
export function toneClass(value) {
  if (value === null || value === undefined || value === 0) return 'text-zinc-300';
  return value > 0 ? 'text-profit' : 'text-loss';
}

/** Diferencia entre dos rentabilidades, en puntos: "+1,25 pt", "−0,40 pt" */
export function formatPoints(value) {
  const number = Math.abs(value).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${number}\u00a0pt`;
}

/** Versión y esfuerzo que declaró el modelo: "Modelo X · esfuerzo alto" */
export function modelLabel(entry) {
  const version = entry.modelVersion ?? 'Versión sin declarar';
  return entry.modelEffort ? `${version} · esfuerzo ${entry.modelEffort}` : version;
}

/** ¿Viene la apuesta de la semana anterior? null si es nueva */
export function carriedLabel(bet) {
  if (!(bet.carriedPct > 0)) return null;
  return bet.carriedPct >= 99.5 ? 'Mantenida' : 'Ampliada';
}

/**
 * Cómo llamar al precio del que parte una apuesta. En lo que se mantiene no hubo compra esa semana:
 * se parte del cierre de la anterior (que puede quedar fuera del rango de la semana, si el lunes
 * abrió con hueco). En lo que se amplía, es la media de ese cierre y lo comprado.
 */
export function entryLabel(bet) {
  if (!(bet.carriedPct > 0)) return 'Entrada';
  return bet.carriedPct >= 99.5 ? 'Cierre anterior' : 'Precio medio';
}

/** ¿Cobró o pagó dividendos la apuesta? Por debajo de una centésima de punto no se enseña */
export function hasDividend(bet) {
  return Number.isFinite(bet.dividendPct) && Math.abs(bet.dividendPct) >= 0.005;
}

/**
 * Comisiones de una semana o de toda la partida, en puntos: siempre restan, así que van con su
 * signo menos y en gris, no en rojo (no son un mal resultado, son el coste de operar).
 */
export function formatFees(feesPct) {
  return formatPoints(feesPct >= 0.005 ? -feesPct : 0);
}

/**
 * Fondo de una celda del historial según su resultado: verde si sube y rojo si baja, más intenso
 * cuanto mayor es el movimiento (tope en ±3 %). El cero no lleva color.
 */
export function heatColor(value) {
  if (!Number.isFinite(value) || Math.abs(value) < 0.005) return undefined;
  const alpha = Math.min(Math.abs(value) / 3, 1) * 0.36 + 0.06;
  return `rgba(${value > 0 ? '16, 185, 129' : '239, 68, 68'}, ${alpha.toFixed(3)})`;
}

/** Orden que cerró una apuesta antes del final de la semana */
export const EXIT_LABEL = { stop: 'Stop', target: 'Objetivo' };

export const DIRECTION_LABEL = { LONG: 'Largo', SHORT: 'Corto' };

/** Etiqueta gris de una apuesta que no se ha comprado esta semana, sino que ya estaba abierta */
export const CARRIED_CLASS = 'rounded px-1.5 py-0.5 text-[11px] font-semibold bg-zinc-700/50 text-zinc-300';

export function directionClass(direction) {
  return direction === 'SHORT' ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300';
}

export const CARD = 'rounded-xl border border-zinc-800 bg-zinc-900/50';
