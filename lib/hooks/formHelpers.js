import { toDateTimeLocalValue } from '@/lib/utils/formatters';

/**
 * Fecha de hoy en hora local con el formato de <input type="date"> (YYYY-MM-DD).
 * `new Date().toISOString().split('T')[0]` da la fecha UTC: entre las 00:00 y la 01:00/02:00
 * (hora peninsular) devolvería el día anterior.
 */
export function todayInputValue() {
  return toDateTimeLocalValue(new Date()).slice(0, 10);
}

/**
 * Lee el mensaje `{ error }` de una respuesta fallida de la API.
 * @param {Response} response
 * @param {string} fallback - Texto a mostrar si la respuesta no trae un mensaje legible.
 * @returns {Promise<string>}
 */
export async function readApiError(response, fallback = 'No se pudo completar la operación') {
  try {
    const data = await response.json();
    if (data && typeof data.error === 'string' && data.error.trim()) {
      return data.error;
    }
  } catch {
    // Respuesta sin JSON (p. ej. un 500 en HTML): se usa el texto alternativo.
  }

  return fallback;
}

/**
 * Lanza un Error con el mensaje de la API si la respuesta no es correcta.
 * Pensado para los manejadores de página cuyos modales muestran `error.message`.
 * @param {Response} response
 * @param {string} fallback
 */
export async function assertApiOk(response, fallback) {
  if (!response.ok) {
    throw new Error(await readApiError(response, fallback));
  }
}
