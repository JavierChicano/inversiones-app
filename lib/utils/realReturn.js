/**
 * Beneficio real: lo que tienes hoy frente a los euros que has puesto de tu bolsillo.
 *
 * El «invertido» de la cartera cuenta como dinero puesto también las ganancias que se reinvierten;
 * aquí la base son solo los euros enviados (menos los que han vuelto). El beneficio suma las
 * inversiones, los CFD y lo que ha dejado el cambio entre euro y dólar.
 */
import { calculateCurrencyExchangeMetrics } from './currencyExchangeMetrics.js';
import { DAY_MS, toTime } from './portfolio.js';
import { amountWithFees } from './transactionTotals.js';

/** Un descuadre menor que esta parte de lo enviado es redondeo, no dinero sin registrar */
const ROUNDING_SHARE = 0.01;

const dayOf = (date) => Math.floor(toTime(date) / DAY_MS);

/** Con menos historia, pasar el resultado a un año sería inventárselo */
const MIN_ANNUAL_DAYS = 90;

/** Lo que entra o sale cada día, por orden, con el acumulado al terminarlo */
function byDay(flows) {
  const days = new Map();
  for (const { date, amount } of flows) days.set(dayOf(date), (days.get(dayOf(date)) ?? 0) + amount);
  let total = 0;
  return [...days].sort(([a], [b]) => a - b).map(([day, amount]) => ({ day, amount, total: (total += amount) }));
}

/** Dólares que faltaban cada día: lo gastado sin un cambio de divisa que lo explique */
function shortfalls(flows) {
  let covered = 0;
  const missing = [];
  for (const { day, total } of byDay(flows)) {
    if (total + covered >= 0) continue;
    missing.push({ day, amount: -(total + covered) });
    covered = -total;
  }
  return missing;
}

/**
 * Rentabilidad anual de cada euro según el tiempo que lleva puesto (TIR): el interés fijo con el que
 * un depósito, con las mismas entradas y salidas, valdría hoy lo mismo.
 * @param {Array<{ day: number, amount: number }>} flows - positivo lo que se pone, negativo lo que se retira
 * @returns {number|null} en %, o null si no hay historia suficiente o no tiene solución
 */
function annualReturn(flows, currentValue, today) {
  if (flows.length === 0 || today - Math.min(...flows.map(({ day }) => day)) < MIN_ANNUAL_DAYS) return null;
  const gap = (rate) => flows.reduce((sum, { day, amount }) => sum + amount * (1 + rate) ** ((today - day) / 365), 0) - currentValue;

  let low = -0.9999;
  let high = 100;
  if (gap(low) > 0 || gap(high) < 0) return null;
  for (let i = 0; i < 100; i += 1) {
    const middle = (low + high) / 2;
    if (gap(middle) > 0) high = middle;
    else low = middle;
  }
  return low * 100;
}

/** Entradas y salidas de la cuenta en dólares */
function dollarFlows({ transactions, exchanges, leveraged }) {
  return [
    ...exchanges.map((item) => ({
      date: item.date,
      amount: item.fromCurrency === 'EUR' ? item.amount * item.exchangeRate : -item.amount,
    })),
    ...transactions.map((item) => ({ date: item.date, amount: item.type === 'BUY' ? -amountWithFees(item) : amountWithFees(item) })),
    ...leveraged.map((item) => ({ date: item.openedAt, amount: -item.margin })),
    ...leveraged
      .filter((item) => item.status === 'CLOSED')
      .map((item) => ({ date: item.closedAt, amount: item.margin + (Number(item.netPnl) || 0) })),
  ];
}

/**
 * @param {{ transactions: Array, exchanges: Array, leveraged?: Array, resultUsd: number, eurUsd: number, now?: Date }} input
 *   `leveraged`: posiciones apalancadas, abiertas y cerradas; `resultUsd`: resultado de las
 *   inversiones y los CFD, realizado y latente; `eurUsd`: dólares por euro hoy
 * @returns {{ profitEur: number, investmentsEur: number, currencyEur: number, contributedEur: number,
 *   capitalEur: number, currentEur: number, roi: number|null,
 *   annualRoi: number|null }}
 *   `contributedEur`: euros puestos y no retirados; `capitalEur`: lo máximo que llegó a haber puesto,
 *   sobre lo que se mide el ROI (así, retirar dinero no lo dispara); `currentEur`: lo que vale hoy;
 *   `annualRoi`: % anual, contando cada euro desde el día en que se puso
 */
export function calculateRealReturn({ transactions, exchanges, leveraged = [], resultUsd, eurUsd, now = new Date() }) {
  const { summary } = calculateCurrencyExchangeMetrics(exchanges, eurUsd);
  const investmentsEur = resultUsd / eurUsd;
  const currencyEur = summary.totalNetEur;
  const profitEur = investmentsEur + currencyEur;

  // También salió del bolsillo lo que se gastó sin registrar el cambio
  const missing = shortfalls(dollarFlows({ transactions, exchanges, leveraged })).map(({ day, amount }) => ({ day, amount: amount / eurUsd }));
  const missingEur = missing.reduce((sum, { amount }) => sum + amount, 0);
  const counted = missingEur > summary.investedEur * ROUNDING_SHARE ? missing : [];

  const contributions = byDay([
    ...exchanges.map((item) => ({ date: item.date, amount: item.fromCurrency === 'EUR' ? item.amount : -item.amount * item.exchangeRate })),
    ...counted.map(({ day, amount }) => ({ date: day * DAY_MS, amount })),
  ]);
  const contributedEur = contributions.at(-1)?.total ?? 0;
  const capitalEur = Math.max(0, ...contributions.map(({ total }) => total));
  const currentEur = contributedEur + profitEur;

  return {
    profitEur,
    investmentsEur,
    currencyEur,
    contributedEur,
    capitalEur,
    currentEur,
    roi: capitalEur > 0 ? (profitEur / capitalEur) * 100 : null,
    annualRoi: annualReturn(contributions, currentEur, dayOf(now)),
  };
}
