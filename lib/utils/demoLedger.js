/**
 * Demostración de la página de inicio ("Lo que apuntas y lo que te devuelve"): unas pocas
 * operaciones de ejemplo y lo que la app calcula con ellas.
 *
 * Las operaciones y los precios son inventados, pero las cuentas no: salen de los mismos motores
 * que usa el dashboard (cartera por lotes, apalancamiento, staking y divisas), así que lo que
 * enseña la demostración es lo que enseñaría la app con esos mismos apuntes.
 */

import { buildDashboardStats, buildPortfolio, summarizeClosedPositions } from './portfolio.js';
import { calculateExposure, calculateQuantity, evaluateOpenPosition } from './leverage.js';
import { calculateStakingProjection } from './staking.utils.js';
import { calculateExchangeProfitLoss } from './currencyExchangeMetrics.js';

/** "Hoy" de la demostración: fijo, para que el resultado no dependa de cuándo se mire */
const DEMO_NOW = new Date('2026-07-01T12:00:00Z');

/** Precios "actuales" de ejemplo, en USD */
const PRICES = { AAPL: 210, BTC: 68000, ETH: 3400, NVDA: 125 };
const ASSET_TYPES = { AAPL: 'STOCK', BTC: 'CRYPTO' };

/** Dólares por euro: al hacer el cambio y "hoy" */
const EUR_USD = { atExchange: 1.08, now: 1.05 };

/**
 * Operaciones de ejemplo, en el orden en que se apuntan.
 *  - `scope`: sección del dashboard donde se registraría.
 *  - `requires`: operación sin la que esta no tiene sentido (no se vende lo que no se compró).
 */
export const DEMO_OPERATIONS = [
  { id: 'fx', scope: 'Divisas', title: 'Cambio de 3.000 € a dólares', detail: 'a 1,08 $ por euro' },
  { id: 'buy-aapl', scope: 'Transacciones', title: 'Compra de 10 AAPL', detail: 'a 180 $, con 1 $ de comisión' },
  { id: 'buy-btc', scope: 'Transacciones', title: 'Compra de 0,02 BTC', detail: 'a 60.000 $, con 2 $ de comisión' },
  { id: 'stake', scope: 'Staking Hub', title: '1,5 ETH en staking', detail: 'al 4 % anual' },
  { id: 'cfd', scope: 'Apalancar', title: 'CFD largo ×5 en NVDA', detail: '400 $ de garantía, entrada a 110 $' },
  {
    id: 'sell-aapl',
    scope: 'Transacciones',
    title: 'Venta de 4 AAPL',
    detail: 'a 205 $, con 1 $ de comisión',
    requires: 'buy-aapl',
  },
];

export const DEMO_OPERATION_IDS = DEMO_OPERATIONS.map((operation) => operation.id);

const TRANSACTIONS = {
  'buy-aapl': { assetTicker: 'AAPL', type: 'BUY', quantity: 10, pricePerUnit: 180, fees: 1, date: '2026-01-14T15:00:00Z' },
  'buy-btc': { assetTicker: 'BTC', type: 'BUY', quantity: 0.02, pricePerUnit: 60000, fees: 2, date: '2026-02-03T10:00:00Z' },
  'sell-aapl': { assetTicker: 'AAPL', type: 'SELL', quantity: 4, pricePerUnit: 205, fees: 1, date: '2026-06-02T15:00:00Z' },
};

const EXCHANGE = { amountEur: 3000 };
const STAKE = { ticker: 'ETH', amount: 1.5, apy: 4 };
const CFD = { ticker: 'NVDA', direction: 'LONG', margin: 400, leverage: 5, entryPrice: 110, openedAt: '2026-04-10T14:00:00Z' };

/**
 * Marca o desmarca una operación respetando las dependencias: al marcar una venta se marca su
 * compra, y al quitar una compra se quita la venta que dependía de ella.
 * @param {string[]} selectedIds
 * @param {string} id
 * @returns {string[]} nueva selección, en el orden de DEMO_OPERATIONS
 */
export function toggleDemoOperation(selectedIds, id) {
  const selected = new Set(selectedIds);

  if (selected.has(id)) {
    selected.delete(id);
    for (const operation of DEMO_OPERATIONS) {
      if (operation.requires === id) selected.delete(operation.id);
    }
  } else {
    selected.add(id);
    const required = DEMO_OPERATIONS.find((operation) => operation.id === id)?.requires;
    if (required) selected.add(required);
  }

  return DEMO_OPERATION_IDS.filter((operationId) => selected.has(operationId));
}

/**
 * Lo que la app devuelve con las operaciones marcadas. Cada bloque es `null` si ninguna de sus
 * operaciones está marcada. Importes en USD salvo `fx.difference`, en EUR.
 * @param {string[]} selectedIds
 * @returns {{
 *   portfolio: { value: number, invested: number, roi: number,
 *     holdings: Array<{ ticker: string, quantity: number, value: number, percentage: number, gainLossPercent: number }> }|null,
 *   analysis: { realized: number, winRate: number, trades: number }|null,
 *   fx: { usd: number, rateThen: number, rateNow: number, difference: number, percentage: number }|null,
 *   staking: { ticker: string, annualCoin: number, annualUsd: number }|null,
 *   leverage: { ticker: string, exposure: number, margin: number, netPnl: number, roi: number,
 *     entryPrice: number, currentPrice: number, liquidationPrice: number }|null,
 * }}
 */
export function computeDemo(selectedIds = []) {
  const selected = new Set(selectedIds);
  // Una venta sin su compra no se tiene en cuenta
  const isOn = (operation) => selected.has(operation.id) && (!operation.requires || selected.has(operation.requires));
  const active = new Set(DEMO_OPERATIONS.filter(isOn).map((operation) => operation.id));

  const transactions = Object.entries(TRANSACTIONS)
    .filter(([id]) => active.has(id))
    .map(([, transaction]) => transaction);

  let portfolio = null;
  let analysis = null;

  if (transactions.length > 0) {
    const built = buildPortfolio(transactions);
    const { stats, stockDistribution } = buildDashboardStats(built, {
      priceMap: PRICES,
      typeMap: ASSET_TYPES,
      now: DEMO_NOW,
    });

    portfolio = {
      value: stats.portfolioTotal,
      invested: stats.invested,
      roi: stats.roi,
      holdings: stockDistribution.map((holding) => ({
        ticker: holding.ticker,
        quantity: holding.quantity,
        value: holding.currentValue,
        percentage: holding.percentage,
        gainLossPercent: holding.gainLossPercent,
      })),
    };

    const { metrics } = summarizeClosedPositions(built, { typeMap: ASSET_TYPES });
    if (metrics.totalTrades > 0) {
      analysis = { realized: metrics.totalGainLoss, winRate: metrics.winRate, trades: metrics.totalTrades };
    }
  }

  let fx = null;
  if (active.has('fx')) {
    const result = calculateExchangeProfitLoss(EXCHANGE.amountEur, EUR_USD.atExchange, EUR_USD.now, 'EUR');
    fx = {
      usd: EXCHANGE.amountEur * EUR_USD.atExchange,
      rateThen: EUR_USD.atExchange,
      rateNow: EUR_USD.now,
      difference: result.difference,
      percentage: result.percentage,
    };
  }

  let staking = null;
  if (active.has('stake')) {
    const { annual } = calculateStakingProjection(STAKE.amount, STAKE.apy, PRICES[STAKE.ticker]);
    staking = { ticker: STAKE.ticker, annualCoin: annual.coin, annualUsd: annual.usd };
  }

  let leverage = null;
  if (active.has('cfd')) {
    const exposure = calculateExposure(CFD.margin, CFD.leverage);
    const position = { ...CFD, quantity: calculateQuantity(exposure, CFD.entryPrice), openFee: 0, dailySwap: 0 };
    const evaluation = evaluateOpenPosition(position, { currentPrice: PRICES[CFD.ticker], now: DEMO_NOW });

    leverage = {
      ticker: CFD.ticker,
      exposure,
      margin: CFD.margin,
      netPnl: evaluation.netPnl,
      roi: evaluation.roi,
      entryPrice: CFD.entryPrice,
      currentPrice: evaluation.currentPrice,
      liquidationPrice: evaluation.liquidationPrice,
    };
  }

  return { portfolio, analysis, fx, staking, leverage };
}
