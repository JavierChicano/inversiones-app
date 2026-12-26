/**
 * Estado de un activo de la watchlist frente a sus dos precios, los dos opcionales: el de compra se
 * alcanza cuando el precio baja hasta él y el de venta cuando sube hasta él.
 */

/** Sitio del precio actual cuando no hay precio de compra ni de venta con los que medirlo */
const CENTER = 50;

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

/** Separación mínima entre dos puntos de compra, en % de la barra: más cerca se pisarían */
const PURCHASE_GAP = 6;

/** Junta en un solo punto las compras que se pisarían, empezando siempre por las dos más cercanas */
function groupPurchases(marks) {
  const groups = marks
    .filter(({ mark }) => mark !== null)
    .sort((a, b) => a.mark - b.mark)
    .map((item) => ({ mark: item.mark, items: [item] }));

  while (groups.length > 1) {
    let nearest = 1;
    for (let i = 2; i < groups.length; i += 1) {
      if (groups[i].mark - groups[i - 1].mark < groups[nearest].mark - groups[nearest - 1].mark) nearest = i;
    }
    const [left, right] = [groups[nearest - 1], groups[nearest]];
    if (right.mark - left.mark >= PURCHASE_GAP) break;
    const items = [...left.items, ...right.items];
    groups.splice(nearest - 1, 2, { mark: items.reduce((sum, item) => sum + item.mark, 0) / items.length, items });
  }
  return groups;
}

/** Las compras en la misma escala que el precio actual, y su precio medio ponderado */
function placePurchases(purchases, price, buy, sell) {
  if (purchases.length === 0) return null;
  const total = purchases.reduce((sum, item) => sum + item.quantity, 0);
  const place = (value) => {
    if (buy || sell) return dotPosition(value, buy, sell);
    return price === null ? null : clamp((CENTER * value) / price);
  };
  return {
    average: purchases.reduce((sum, item) => sum + item.price * item.quantity, 0) / total,
    count: purchases.length,
    groups: groupPurchases(purchases.map((item) => ({ price: item.price, date: item.date, mark: place(item.price) }))),
  };
}

/**
 * @param {{ currentPrice?: number, buyPrice?: number|null, sellPrice?: number|null,
 *   purchases?: Array<{ price: number, quantity: number, date: * }> }} item
 * @returns {{ price: number|null, buy: object|null, sell: object|null, signal: 'BUY'|'SELL'|null,
 *   distance: number|null, dot: number|null,
 *   purchases: { average: number, count: number, groups: Array<{ mark: number, items: Array }> }|null }} `buy` y `sell`: `{ price, mark, reached, gap }`, con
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

  const purchases = placePurchases(item.purchases ?? [], price, buyPrice, sellPrice);
  let dot = null;
  if (price && (buy || sell)) dot = dotPosition(price, buyPrice, sellPrice);
  else if (price && purchases) dot = CENTER;

  return { price, buy, sell, signal, distance, dot, purchases };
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
