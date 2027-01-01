/**
 * Proveedor principal de precios: Alpaca (plan gratuito, requiere ALPACA_API_KEY y ALPACA_API_SECRET).
 *
 * El límite es de 200 peticiones por minuto y una petición cuenta como una sola lleve los
 * símbolos que lleve, así que el número de activos no gasta cupo: en cada refresco se piden todos.
 *
 *  - Acciones y ETF de EE. UU.: se combinan los dos feeds gratuitos (ver `pickStockPrice`).
 *  - Criptomonedas contra USD: precio medio de compra/venta (ver `pickCryptoPrice`).
 *
 * No cubre forex, índices ni bolsa europea. Un símbolo que Alpaca no tiene no rompe la petición:
 * simplemente no viene en la respuesta, y quien llama lo manda al proveedor de respaldo.
 */

import { FETCH_TIMEOUT_MS, chunkArray, parsePrice } from './assetData.service.js';

const ALPACA_DATA_URL = 'https://data.alpaca.markets';

/** Probado con 4.000 símbolos en una petición; se trocea mucho antes para no alargar la URL */
export const ALPACA_SYMBOLS_PER_REQUEST = 1000;

/** Una operación de IEX con menos de 15 minutos gana al feed consolidado, que llega con ese retraso */
export const FRESH_TRADE_MS = 15 * 60 * 1000;

/** Cripto: la horquilla debe ser reciente y razonable para fiarse de su punto medio */
export const FRESH_CRYPTO_QUOTE_MS = 10 * 60 * 1000;
export const MAX_CRYPTO_SPREAD = 0.02;

/** Condiciones de una operación hecha fuera del horario normal (antes de la apertura o tras el cierre) */
const EXTENDED_HOURS_CONDITIONS = new Set(['T', 'U']);

/**
 * Alpaca valida el formato de cada símbolo y, si uno no lo cumple, rechaza la petición entera con
 * un 400 (un símbolo bien formado que no conoce, en cambio, solo se omite). Por eso se filtran
 * antes con sus mismas reglas: acciones, letras y puntos (BRK.B sí; BRK-B, 3M o A1 no); cripto,
 * solo letras (1INCH o USD1 no). Lo que no pasa el filtro va al proveedor de respaldo.
 */
const STOCK_SYMBOL = /^[A-Z][A-Z.]{0,14}$/;
const CRYPTO_SYMBOL = /^[A-Z]{1,15}$/;

export function getAlpacaCredentials() {
  return { key: process.env.ALPACA_API_KEY || '', secret: process.env.ALPACA_API_SECRET || '' };
}

export function isAlpacaConfigured() {
  const { key, secret } = getAlpacaCredentials();
  return Boolean(key && secret);
}

/** Motivo de un fallo en una frase corta y sin datos sensibles (se enseña en el aviso del panel) */
export function describeAlpacaError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return `sin respuesta en ${FETCH_TIMEOUT_MS / 1000} s`;
  }
  return String(error?.message || error || 'error desconocido').slice(0, 160);
}

async function alpacaGet(path, params) {
  const { key, secret } = getAlpacaCredentials();
  const response = await fetch(`${ALPACA_DATA_URL}${path}?${new URLSearchParams(params)}`, {
    headers: { Accept: 'application/json', 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    // El motivo que da Alpaca (p. ej. "invalid symbol: X") ayuda a entender el aviso del panel
    const detail = await response
      .json()
      .then((body) => (typeof body?.message === 'string' ? body.message.trim().slice(0, 100) : ''))
      .catch(() => '');
    throw new Error(detail ? `HTTP ${response.status} (${detail})` : `HTTP ${response.status}`);
  }

  return response.json();
}

function ageMs(isoTime, now) {
  const time = Date.parse(isoTime);
  return Number.isFinite(time) ? now - time : Infinity;
}

/** La última operación solo sirve si es de la sesión normal: las de fuera de horario no fijan el precio */
function regularTrade(trade) {
  const price = parsePrice(trade?.p);
  if (!price) return null;
  if ((trade.c || []).some((condition) => EXTENDED_HOURS_CONDITIONS.has(condition))) return null;
  return { price, time: trade.t };
}

/**
 * Precio de una acción a partir de los dos feeds gratuitos, válido a cualquier hora sin mirar el reloj:
 *
 *  1. Si IEX (tiempo real, una sola bolsa) tiene una operación de la sesión normal con menos de
 *     15 minutos, se usa esa: en valores líquidos es el dato más cercano al precio real.
 *  2. Si no, el cierre de la barra diaria del feed consolidado (todas las bolsas, 15 minutos de
 *     retraso): con el mercado abierto es el precio de hace un cuarto de hora y cubre los valores
 *     que apenas negocian en IEX; con el mercado cerrado es el cierre oficial de la última sesión.
 *
 * Las operaciones de fuera de horario se descartan, así que tras el cierre el precio queda fijo en
 * el cierre oficial hasta la siguiente apertura.
 *
 * @param {object|undefined} live - snapshot del feed `iex`
 * @param {object|undefined} consolidated - snapshot del feed `delayed_sip`
 * @param {number} now - ms desde epoch
 * @returns {number|null}
 */
export function pickStockPrice(live, consolidated, now) {
  const liveTrade = regularTrade(live?.latestTrade);
  if (liveTrade && ageMs(liveTrade.time, now) < FRESH_TRADE_MS) return liveTrade.price;

  const consolidatedClose = parsePrice(consolidated?.dailyBar?.c);
  if (consolidatedClose) return consolidatedClose;

  // Sin feed consolidado (falló su petición): lo mejor que tenga IEX
  return parsePrice(live?.dailyBar?.c) || liveTrade?.price || null;
}

/**
 * Precio de una criptomoneda: punto medio de la horquilla de compra/venta. En Alpaca las
 * operaciones de cripto son escasas (la última puede tener horas) pero la horquilla se actualiza
 * cada pocos segundos. Si no hay horquilla reciente y estrecha, vale una operación reciente; si
 * tampoco (pares que Alpaca ya no negocia devuelven datos de hace años), no hay precio.
 *
 * @param {object|undefined} snapshot
 * @param {number} now - ms desde epoch
 * @returns {number|null}
 */
export function pickCryptoPrice(snapshot, now) {
  const quote = snapshot?.latestQuote;
  const bid = parsePrice(quote?.bp);
  const ask = parsePrice(quote?.ap);

  if (bid && ask && ask >= bid && ageMs(quote.t, now) < FRESH_CRYPTO_QUOTE_MS) {
    const middle = (bid + ask) / 2;
    if ((ask - bid) / middle <= MAX_CRYPTO_SPREAD) return middle;
  }

  const tradePrice = parsePrice(snapshot?.latestTrade?.p);
  if (tradePrice && ageMs(snapshot.latestTrade.t, now) < FRESH_CRYPTO_QUOTE_MS) return tradePrice;

  return null;
}

/**
 * Precios de acciones y ETF de EE. UU. Dos peticiones por cada 1.000 símbolos (una por feed).
 * Lanza si Alpaca no responde por ninguno de los dos feeds; con uno solo sigue adelante.
 * @param {string[]} tickers
 * @param {{ now?: number }} [options]
 * @returns {Promise<Map<string, number>>} ticker → precio (solo los que Alpaca cubre)
 */
export async function fetchAlpacaStockPrices(tickers, { now = Date.now() } = {}) {
  const prices = new Map();
  const symbols = tickers.filter((ticker) => STOCK_SYMBOL.test(ticker));

  for (const chunk of chunkArray(symbols, ALPACA_SYMBOLS_PER_REQUEST)) {
    const list = chunk.join(',');
    const [live, consolidated] = await Promise.allSettled([
      alpacaGet('/v2/stocks/snapshots', { symbols: list, feed: 'iex' }),
      alpacaGet('/v2/stocks/snapshots', { symbols: list, feed: 'delayed_sip' }),
    ]);

    if (live.status === 'rejected' && consolidated.status === 'rejected') {
      throw live.reason;
    }
    for (const [feed, outcome] of [['iex', live], ['delayed_sip', consolidated]]) {
      if (outcome.status === 'rejected') {
        console.warn(`Alpaca: el feed ${feed} no respondió (${describeAlpacaError(outcome.reason)}); se sigue con el otro`);
      }
    }

    for (const ticker of chunk) {
      const price = pickStockPrice(live.value?.[ticker], consolidated.value?.[ticker], now);
      if (price) prices.set(ticker, price);
    }
  }

  return prices;
}

/**
 * Precios en USD de criptomonedas (par `<TICKER>/USD`), todas en una petición.
 * @param {string[]} tickers
 * @param {{ now?: number }} [options]
 * @returns {Promise<Map<string, number>>} ticker → precio (solo las que Alpaca negocia)
 */
export async function fetchAlpacaCryptoPrices(tickers, { now = Date.now() } = {}) {
  const prices = new Map();
  const symbols = tickers.filter((ticker) => CRYPTO_SYMBOL.test(ticker));

  for (const chunk of chunkArray(symbols, ALPACA_SYMBOLS_PER_REQUEST)) {
    const body = await alpacaGet('/v1beta3/crypto/us/snapshots', {
      symbols: chunk.map((ticker) => `${ticker}/USD`).join(','),
    });

    for (const ticker of chunk) {
      const price = pickCryptoPrice(body?.snapshots?.[`${ticker}/USD`], now);
      if (price) prices.set(ticker, price);
    }
  }

  return prices;
}

/**
 * Barras del feed consolidado, ajustadas por splits, con todas sus páginas. El plan gratuito solo
 * sirve este feed con 15 minutos de retraso: si `end` es más reciente, Alpaca rechaza la petición,
 * así que quien llama debe dejar ese margen. Un símbolo que Alpaca no conoce no viene en el resultado.
 * @param {string[]} tickers
 * @param {{ timeframe: string, start: string, end: string }} query
 * @param {(bar: object) => object|null} read - convierte una barra de Alpaca; null para descartarla
 * @returns {Promise<Map<string, object[]>>} ticker → barras, en el orden en que llegan
 */
async function fetchStockBars(tickers, { timeframe, start, end }, read) {
  const bars = new Map();
  const symbols = [...new Set(tickers)].filter((ticker) => STOCK_SYMBOL.test(ticker));

  for (const chunk of chunkArray(symbols, ALPACA_SYMBOLS_PER_REQUEST)) {
    let pageToken = null;

    do {
      const params = { symbols: chunk.join(','), timeframe, start, end, adjustment: 'split', feed: 'sip', limit: '10000' };
      if (pageToken) params.page_token = pageToken;
      const body = await alpacaGet('/v2/stocks/bars', params);

      for (const [ticker, list] of Object.entries(body?.bars || {})) {
        const rows = bars.get(ticker) || [];
        for (const bar of list || []) {
          const row = typeof bar?.t === 'string' ? read(bar) : null;
          if (row) rows.push(row);
        }
        bars.set(ticker, rows);
      }

      pageToken = body?.next_page_token || null;
    } while (pageToken);
  }

  return bars;
}

/**
 * Barras diarias (apertura, máximo, mínimo y cierre oficiales de cada sesión).
 * @param {string[]} tickers
 * @param {{ start: string, end: string }} range - fechas ISO ('YYYY-MM-DD' o con hora)
 * @returns {Promise<Map<string, Array<{ date: string, open: number, high: number, low: number, close: number }>>>}
 *   ticker → sesiones en orden cronológico (`date` es la fecha de Nueva York)
 */
export async function fetchAlpacaDailyBars(tickers, { start, end }) {
  const bars = await fetchStockBars(tickers, { timeframe: '1Day', start, end }, (bar) => {
    const [open, high, low, close] = [bar.o, bar.h, bar.l, bar.c].map(parsePrice);
    // La barra diaria lleva la medianoche de Nueva York, que cae en el mismo día en UTC
    return open && high && low && close ? { date: bar.t.slice(0, 10), open, high, low, close } : null;
  });

  for (const sessions of bars.values()) sessions.sort((a, b) => a.date.localeCompare(b.date));
  return bars;
}

/**
 * Dividendos en efectivo de unos activos entre dos fechas. La fecha de cada uno es la del primer
 * día en que el activo cotiza ya sin el dividendo: lo cobra quien lo tenía la víspera. Las barras
 * de `fetchStockBars` van ajustadas por desdoblamientos pero no por dividendos, así que quien mida
 * un resultado con ellas tiene que sumarlos aparte.
 * @param {string[]} tickers
 * @param {{ start: string, end: string }} range - fechas 'YYYY-MM-DD', las dos incluidas
 * @returns {Promise<Map<string, Array<{ date: string, amount: number }>>>} ticker → dividendos por
 *   acción, en orden; si un activo reparte dos el mismo día, van sumados. Sin dividendos, no viene
 */
export async function fetchAlpacaDividends(tickers, { start, end }) {
  const dividends = new Map();
  const symbols = [...new Set(tickers)].filter((ticker) => STOCK_SYMBOL.test(ticker));

  for (const chunk of chunkArray(symbols, ALPACA_SYMBOLS_PER_REQUEST)) {
    let pageToken = null;

    do {
      const params = { symbols: chunk.join(','), types: 'cash_dividend', start, end, limit: '1000' };
      if (pageToken) params.page_token = pageToken;
      const body = await alpacaGet('/v1/corporate-actions', params);

      for (const item of body?.corporate_actions?.cash_dividends || []) {
        const amount = parsePrice(item?.rate);
        const date = typeof item?.ex_date === 'string' ? item.ex_date.slice(0, 10) : '';
        if (!amount || !date || typeof item.symbol !== 'string') continue;

        const byDate = dividends.get(item.symbol) || new Map();
        byDate.set(date, (byDate.get(date) ?? 0) + amount);
        dividends.set(item.symbol, byDate);
      }

      pageToken = body?.next_page_token || null;
    } while (pageToken);
  }

  return new Map(
    [...dividends].map(([ticker, byDate]) => [ticker, [...byDate].map(([date, amount]) => ({ date, amount })).sort((a, b) => a.date.localeCompare(b.date))])
  );
}

/**
 * Barras de un minuto: sirven para saber en qué orden se alcanzaron dos precios dentro de una
 * sesión. Sus máximos y mínimos coinciden con los de la barra diaria; la apertura del primer
 * minuto puede diferir en céntimos de la oficial.
 * @param {string[]} tickers
 * @param {{ start: string, end: string }} range - instantes ISO
 * @returns {Promise<Map<string, Array<{ time: number, open: number, high: number, low: number }>>>}
 *   ticker → minutos en orden cronológico (`time` en ms)
 */
export async function fetchAlpacaMinuteBars(tickers, { start, end }) {
  const bars = await fetchStockBars(tickers, { timeframe: '1Min', start, end }, (bar) => {
    const [open, high, low] = [bar.o, bar.h, bar.l].map(parsePrice);
    const time = Date.parse(bar.t);
    return open && high && low && Number.isFinite(time) ? { time, open, high, low } : null;
  });

  for (const minutes of bars.values()) minutes.sort((a, b) => a.time - b.time);
  return bars;
}
