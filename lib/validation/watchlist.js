import { fail, normalizeTicker, ok, toFiniteNumber, toOptionalText } from './common.js';
import { ASSET_TYPES } from './transaction.js';

export const MAX_WATCHLIST_NOTES_LENGTH = 500;

// Tickers de cripto habituales para inferir el tipo cuando el cliente no lo indica
const KNOWN_CRYPTO_TICKERS = new Set([
  'BTC', 'ETH', 'USDT', 'USDC', 'BNB', 'SOL', 'XRP', 'ADA', 'DOGE', 'TRX', 'TON', 'LINK',
  'AVAX', 'DOT', 'MATIC', 'POL', 'UNI', 'LTC', 'BCH', 'ATOM', 'NEAR', 'SUI', 'APT', 'ARB',
  'OP', 'XLM', 'HBAR', 'ALGO', 'VET', 'FIL', 'ICP', 'INJ', 'TIA', 'SHIB', 'PEPE', 'KAS',
]);

export function inferAssetType(ticker) {
  return KNOWN_CRYPTO_TICKERS.has(ticker) ? 'CRYPTO' : 'STOCK';
}

const PRICE_FIELDS = [
  ['buyPrice', 'El precio de compra debe ser positivo'],
  ['sellPrice', 'El precio de venta debe ser positivo'],
];

/** Lee los precios que vengan en el cuerpo; vacío o null borra el precio */
function parsePrices(body) {
  const prices = {};
  for (const [field, error] of PRICE_FIELDS) {
    const value = body[field];
    if (value === undefined) continue;
    if (value === null || value === '') {
      prices[field] = null;
      continue;
    }
    const number = toFiniteNumber(value);
    if (number === null || number <= 0) return { error };
    prices[field] = number;
  }
  return { prices };
}

/**
 * Con los dos precios definidos, el de compra tiene que ser menor que el de venta.
 * @returns {string|null} mensaje de error, o null si es correcto
 */
export function priceOrderError({ buyPrice, sellPrice }) {
  return buyPrice && sellPrice && buyPrice >= sellPrice ? 'El precio de compra debe ser menor que el de venta' : null;
}

/**
 * Valida el alta de un activo en la watchlist.
 */
export function validateNewWatchlistItem(body = {}) {
  const assetTicker = normalizeTicker(body.assetTicker ?? body.ticker);
  if (!assetTicker) {
    return fail('Ticker requerido');
  }

  const assetType = body.assetType ? String(body.assetType).toUpperCase() : inferAssetType(assetTicker);
  if (!ASSET_TYPES.includes(assetType)) {
    return fail('Tipo de asset inválido');
  }

  const { prices, error } = parsePrices(body);
  if (error) return fail(error);
  const { buyPrice = null, sellPrice = null } = prices;
  const orderError = priceOrderError({ buyPrice, sellPrice });
  if (orderError) return fail(orderError);

  const notes = toOptionalText(body.notes, MAX_WATCHLIST_NOTES_LENGTH);

  return ok({ assetTicker, assetType, buyPrice, sellPrice, notes });
}

/**
 * Valida una actualización parcial de un item de watchlist. El orden entre los dos precios se
 * comprueba en la ruta, con el que ya estuviera guardado (`priceOrderError`).
 */
export function validateWatchlistUpdate(body = {}) {
  const { prices: updates, error } = parsePrices(body);
  if (error) return fail(error);

  if (body.notes !== undefined) {
    updates.notes = toOptionalText(body.notes, MAX_WATCHLIST_NOTES_LENGTH);
  }

  if (Object.keys(updates).length === 0) {
    return fail('No hay campos para actualizar');
  }

  return ok(updates);
}
