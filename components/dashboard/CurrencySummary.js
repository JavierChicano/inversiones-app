'use client';

import Amount from '../Amount';
import SummaryRow from './SummaryRow';
import { formatCurrency, formatPercent, formatRate, formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';

const toneOf = (value) => (value >= 0 ? 'text-green-400' : 'text-red-400');

/**
 * Resumen de Divisas en un solo bloque (propuesta 5): cuánto valen hoy los dólares que siguen
 * abiertos, cuánto capital ha vuelto a euros y qué resultado deja el cambio.
 *
 * @param {{ metrics: object, eurToUsd: number, returns: number }} props - `metrics`: el `summary` de
 *   `calculateCurrencyExchangeMetrics`; `returns`: número de cambios USD→EUR
 */
export default function CurrencySummary({ metrics, eurToUsd, returns }) {
  const { investedEur, recoveredEur, openCostEur, openCurrentValueEur, openUnrealizedEur, realizedNetEur, totalNetEur, recoveryRate } = metrics;
  const hasOpen = openCostEur > 0;
  // Tipo medio de los dólares que quedan abiertos: dólares abiertos entre lo que costaron en euros
  const averageRate = hasOpen ? (openCurrentValueEur * eurToUsd) / openCostEur : 0;

  return (
    <section
      aria-label="Resumen de divisas"
      className="grid gap-6 rounded-xl border border-zinc-800 bg-zinc-900/50 p-6 md:grid-cols-2 md:gap-10"
    >
      <div>
        <h3 className="text-sm font-medium text-zinc-400">Dólares en cartera, a precio de hoy</h3>
        <div className="mt-1 whitespace-nowrap text-4xl font-bold tracking-tight tabular-nums text-white">
          <Amount>{formatCurrency(openCurrentValueEur)}</Amount>
        </div>
        <p className="mt-1 text-sm tabular-nums text-zinc-500">
          {hasOpen ? (
            <>
              te costaron <Amount>{formatCurrency(openCostEur)}</Amount> ·{' '}
              <span className={`whitespace-nowrap ${toneOf(openUnrealizedEur)}`}>
                <Amount>{formatSignedCurrency(openUnrealizedEur)}</Amount> (
                {formatSignedPercent((openUnrealizedEur / openCostEur) * 100)})
              </span>{' '}
              por el cambio
            </>
          ) : (
            'ahora mismo no tienes dólares comprados con euros'
          )}
        </p>

        <div className="mt-5 flex items-baseline justify-between gap-4">
          <span className="text-sm text-zinc-400">Capital que ha vuelto a euros</span>
          <strong className="tabular-nums text-white">{formatPercent(recoveryRate)}</strong>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full rounded-full bg-[#338ced]" style={{ width: `${Math.max(0, Math.min(recoveryRate, 100))}%` }} />
        </div>
        <p className="mt-1.5 text-xs tabular-nums text-zinc-500">
          <Amount>{formatCurrency(recoveredEur)}</Amount> recuperados de <Amount>{formatCurrency(investedEur)}</Amount> enviados
        </p>
      </div>

      <dl className="divide-y divide-zinc-800 self-center">
        <SummaryRow label="Tipo actual">1 EUR = {formatRate(eurToUsd)} USD</SummaryRow>
        <SummaryRow label="Tipo de cambio medio de compra">{averageRate > 0 ? formatRate(averageRate) : '—'}</SummaryRow>
        <SummaryRow label="Ya realizado" hint={`${returns} ${returns === 1 ? 'vuelta' : 'vueltas'} a euros`} tone={toneOf(realizedNetEur)}>
          <Amount>{formatSignedCurrency(realizedNetEur)}</Amount>
        </SummaryRow>
        <SummaryRow label="Resultado por divisa" tone={toneOf(totalNetEur)} total>
          <Amount>{formatSignedCurrency(totalNetEur)}</Amount>
        </SummaryRow>
      </dl>
    </section>
  );
}
