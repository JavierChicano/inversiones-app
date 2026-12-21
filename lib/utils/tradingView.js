/**
 * Enlace a la ficha de un activo en TradingView (resumen, gráfico y noticias).
 *
 * No hace falta la bolsa: TradingView resuelve el ticker solo a su cotización principal
 * (`/symbols/NVDA/` es la misma ficha que `/symbols/NASDAQ-NVDA/`). Las criptomonedas se guardan
 * sin la divisa (`SOL`) y se enlaza su par contra el dólar (`SOLUSD`), que es en el que están
 * todos los precios de la app.
 *
 * @param {string} ticker
 * @param {string} [type] tipo del asset ('STOCK', 'CRYPTO', 'INDEX', 'FIAT')
 * @returns {string|null} `null` si no hay ticker
 */
export function tradingViewUrl(ticker, type) {
  const symbol = String(ticker ?? '').trim().toUpperCase();
  if (!symbol) return null;

  const tvSymbol = type === 'CRYPTO' ? `${symbol}USD` : symbol;
  return `https://www.tradingview.com/symbols/${encodeURIComponent(tvSymbol)}/`;
}
