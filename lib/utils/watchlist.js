/**
 * Estado de un activo de la watchlist frente a sus dos precios, los dos opcionales: el de compra se
 * alcanza cuando el precio baja hasta él y el de venta cuando sube hasta él.
 */

/** Sitio de cada marca en la barra, en %: dejan a los lados la zona de compra y la de venta */
const BUY_MARK = 16;
const SELL_MARK = 84;
const EDGE = 3;

const positive = (value) => (Number(value) > 0 ? Number(value) : null);
const clamp = (value) => Math.min(100 - EDGE, Math.max(EDGE, value));

/**
 * Sitio del precio actual en la barra (0-100). Con los dos precios, la escala va de uno a otro; con
 * uno solo, la distancia a la marca es proporcional a lo que falta para llegar.
 */
function dotPosition(price, buy, sell) {
  if (buy && sell) return clamp(BUY_MARK + ((price - buy) / (sell - buy)) * (SELL_MARK - BUY_MARK));
  if (sell) return clamp((SELL_MARK * price) / sell);
  if (price <= buy) return clamp((BUY_MARK * price) / buy);
  return clamp(BUY_MARK + (100 - BUY_MARK) * (1 - buy / price));
}

/**
 * @param {{ currentPrice?: number, buyPrice?: number|null, sellPrice?: number|null }} item
 * @returns {{ price: number|null, buy: object|null, sell: object|null, signal: 'BUY'|'SELL'|null,
 *   distance: number|null, dot: number|null }} `buy` y `sell`: `{ price, mark, reached, gap }`, con
 *   `gap` = % que tiene que moverse el precio para llegar; `distance`: % que falta para el más
 *   cercano (0 si ya ha llegado a uno, null si no se puede saber)
 */
export function evaluateWatchlistItem(item) {
  const price = positive(item.currentPrice);
  const buyPrice = positive(item.buyPrice);
  const sellPrice = positive(item.sellPrice);

  const side = (target, mark, reached) =>
    target && { price: target, mark, reached: price !== null && reached, gap: price === null ? null : (target / price - 1) * 100 };
  const buy = side(buyPrice, BUY_MARK, price <= buyPrice);
  const sell = side(sellPrice, SELL_MARK, price >= sellPrice);

  const signal = buy?.reached ? 'BUY' : sell?.reached ? 'SELL' : null;
  const gaps = [buy, sell].filter((entry) => entry && entry.gap !== null).map((entry) => Math.abs(entry.gap));
  const distance = signal ? 0 : gaps.length > 0 ? Math.min(...gaps) : null;

  return { price, buy, sell, signal, distance, dot: price && (buy || sell) ? dotPosition(price, buyPrice, sellPrice) : null };
}

/**
 * Activos con su estado, del que ya ha llegado a un precio al que más le falta; al final, los que no
 * tienen precios. A igualdad, se respeta el orden de entrada.
 * @param {Array<object>} items
 * @returns {Array<{ item: object, status: ReturnType<typeof evaluateWatchlistItem> }>}
 */
export function sortWatchlist(items) {
  return items
    .map((item) => ({ item, status: evaluateWatchlistItem(item) }))
    .sort((a, b) => {
      const left = a.status.distance ?? Infinity;
      const right = b.status.distance ?? Infinity;
      return left === right ? 0 : left - right;
    });
}
