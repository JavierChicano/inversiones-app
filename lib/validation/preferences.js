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

/** Monedas en las que se puede ver el panel ("moneda principal") */
export const MAIN_CURRENCIES = ['EUR', 'USD'];

/**
 * Valida el body de PATCH /api/profile/preferences. Trae al menos una de las dos:
 * - `navbarMarkets`: array de ids de mercado (vacío = ninguno) o `null` (todos, el valor por defecto);
 * - `currencyPreference`: moneda principal del panel, 'EUR' o 'USD'.
 * Devuelve solo las que vienen, para no pisar la otra.
 */
export function validatePreferences(body = {}) {
  const { navbarMarkets, currencyPreference } = body;

  if (navbarMarkets === undefined && currencyPreference === undefined) {
    return fail('No hay ninguna preferencia que guardar');
  }

  const data = {};

  if (currencyPreference !== undefined) {
    if (!MAIN_CURRENCIES.includes(currencyPreference)) {
      return fail('La moneda principal debe ser EUR o USD');
    }
    data.currencyPreference = currencyPreference;
  }

  if (navbarMarkets === null) {
    data.navbarMarkets = null;
  } else if (navbarMarkets !== undefined) {
    if (!Array.isArray(navbarMarkets)) {
      return fail('navbarMarkets debe ser una lista de mercados o null');
    }

    const unknownIndex = navbarMarkets.findIndex((id) => !MARKET_IDS.includes(id));
    if (unknownIndex >= 0) {
      return fail(`Mercado desconocido: ${String(navbarMarkets[unknownIndex]).slice(0, 40)}`);
    }

    data.navbarMarkets = normalizeMarketIds(navbarMarkets);
  }

  return ok(data);
}

/**
 * Moneda principal guardada en `users.currency_preference`. Todo lo que no sea 'USD' (incluido
 * un valor ausente) es 'EUR', la moneda con la que nació el panel.
 * @param {string|null|undefined} stored
 * @returns {'EUR'|'USD'}
 */
export function parseStoredCurrency(stored) {
  return stored === 'USD' ? 'USD' : 'EUR';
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
