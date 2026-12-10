import { fail, ok } from './common.js';
import { MARKET_IDS } from '../utils/marketSessions.js';

/**
 * Deja una lista de ids de mercado sin repetidos ni desconocidos y en el orden del catálogo.
 * @param {unknown[]} ids
 * @returns {string[]}
 */
function normalizeMarketIds(ids) {
  return MARKET_IDS.filter((id) => ids.includes(id));
}

/**
 * Valida el body de PATCH /api/profile/preferences.
 * `navbarMarkets`: array de ids de mercado (vacío = ninguno) o `null` (todos, el valor por defecto).
 */
export function validatePreferences(body = {}) {
  const { navbarMarkets } = body;

  if (navbarMarkets === undefined) {
    return fail('No hay ninguna preferencia que guardar');
  }

  if (navbarMarkets === null) {
    return ok({ navbarMarkets: null });
  }

  if (!Array.isArray(navbarMarkets)) {
    return fail('navbarMarkets debe ser una lista de mercados o null');
  }

  const unknownIndex = navbarMarkets.findIndex((id) => !MARKET_IDS.includes(id));
  if (unknownIndex >= 0) {
    return fail(`Mercado desconocido: ${String(navbarMarkets[unknownIndex]).slice(0, 40)}`);
  }

  return ok({ navbarMarkets: normalizeMarketIds(navbarMarkets) });
}

/**
 * Convierte el valor guardado en la columna `users.navbar_markets` en la lista de ids.
 * Un valor ausente o ilegible equivale a "todos" (`null`); los ids que ya no existen se descartan.
 * @param {string|null|undefined} stored - array JSON
 * @returns {string[]|null}
 */
export function parseStoredNavbarMarkets(stored) {
  if (typeof stored !== 'string' || !stored) return null;

  try {
    const ids = JSON.parse(stored);
    return Array.isArray(ids) ? normalizeMarketIds(ids) : null;
  } catch {
    return null;
  }
}
