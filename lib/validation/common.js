/** Helpers de validación compartidos por las rutas de la API. */

export const TICKER_REGEX = /^[A-Z0-9.\-/]{1,20}$/;

/** Normaliza un ticker: mayúsculas y sin espacios. Devuelve '' si no es válido. */
export function normalizeTicker(value) {
  if (typeof value !== 'string') return '';
  const ticker = value.trim().toUpperCase();
  return TICKER_REGEX.test(ticker) ? ticker : '';
}

/** Convierte a número finito; devuelve null si no se puede. */
export function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(number) ? number : null;
}

const DATE_TEXT_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}(?:[T ].*)?$/;
const MIN_DATE_MS = Date.UTC(1990, 0, 1);
const MAX_DATE_MS = Date.UTC(2100, 0, 1);

/**
 * Convierte a Date válida. Acepta 'YYYY-MM-DD', ISO 8601 ('YYYY-MM-DDTHH:mm...'), un Date o un
 * timestamp en milisegundos, siempre dentro de un rango razonable (1990–2100): así un número
 * como 20250115 o una cadena cualquiera que `new Date()` interpretaría a su manera no acaban
 * guardados como fechas absurdas. Devuelve null si no es válida.
 */
export function toValidDate(value) {
  if (value === null || value === undefined || value === '') return null;

  let date;
  if (value instanceof Date) {
    date = new Date(value.getTime());
  } else if (typeof value === 'number') {
    date = new Date(value);
  } else if (typeof value === 'string' && DATE_TEXT_REGEX.test(value.trim())) {
    date = new Date(value.trim());
  } else {
    return null;
  }

  const time = date.getTime();
  if (Number.isNaN(time) || time < MIN_DATE_MS || time > MAX_DATE_MS) return null;

  return date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Indica si la fecha queda en el futuro. Se deja un día de margen porque las fechas sin hora
 * ('YYYY-MM-DD') se interpretan en UTC y el "hoy" del usuario puede ir por delante.
 */
export function isFutureDate(date, now = new Date()) {
  return date.getTime() > now.getTime() + DAY_MS;
}

/** Tope de magnitud para cantidades, precios e importes (evita valores que desbordan los cálculos). */
export const MAX_AMOUNT = 1e12;

/** Texto recortado y limitado en longitud; devuelve null si queda vacío. */
export function toOptionalText(value, maxLength = 500) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  return text.slice(0, maxLength);
}

export function ok(data) {
  return { ok: true, data };
}

export function fail(error, status = 400) {
  return { ok: false, error, status };
}
