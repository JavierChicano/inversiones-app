'use client';

import Amount from '../Amount';
import { formatCurrency, formatPercent, formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';
import { DEFAULT_EUR_USD_RATE } from '@/lib/utils/currencyExchangeMetrics';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import { riskClasses } from './LeveragedPositionsTable';
import SummaryRow from './SummaryRow';

const toneOf = (value) => (value >= 0 ? 'text-green-400' : 'text-red-400');

/** «2 cierres, los 2 con ganancia», «3 cierres, 2 con ganancia» o «sin cierres todavía» */
function describeCloses(closed, winning) {
  if (closed === 0) return 'sin cierres todavía';
  if (closed === 1) return `1 cierre, ${winning === 1 ? 'con' : 'sin'} ganancia`;
  if (winning === closed) return `${closed} cierres, los ${closed} con ganancia`;
  return `${closed} cierres, ${winning === 0 ? 'ninguno' : winning} con ganancia`;
}

/**
 * Resumen de Apalancar en un solo bloque (propuesta 8.1). Sin posiciones abiertas se queda en una
 * línea con lo ya realizado.
 *
 * @param {{ summary: object, eurUsd: number, liquidationLevel: number }} props - `summary`: el de
 *   `summarizeLeveragedPositions`, en USD; se enseña en la moneda principal (Perfil)
 */
export default function LeverageSummary({ summary, eurUsd = DEFAULT_EUR_USD_RATE, liquidationLevel = 0.5 }) {
  const { currency, fromUsd } = useMainCurrency();
  const money = (usd) => formatCurrency(fromUsd(usd || 0, eurUsd), currency);
  const signedMoney = (usd) => formatSignedCurrency(fromUsd(usd || 0, eurUsd), currency);

  const { openCount, closedCount, winningClosed = 0, liquidations, realizedNetPnl, unrealizedNetPnl } = summary;
  const liquidationsLabel = `${liquidations} ${liquidations === 1 ? 'liquidación' : 'liquidaciones'}`;

  if (openCount === 0) {
    return (
      <section
        aria-label="Resumen de Apalancar"
        className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 rounded-xl border border-zinc-800 bg-zinc-900/50 px-6 py-4"
      >
        <p className="text-sm text-zinc-500">
          <strong className="text-base font-semibold text-white">Sin posiciones abiertas</strong> · {describeCloses(closedCount, winningClosed)}
          {closedCount > 0 && ` · ${liquidationsLabel}`}
        </p>
        {closedCount > 0 && (
          <p className="whitespace-nowrap text-sm tabular-nums text-zinc-400">
            Realizado{' '}
            <strong className={`text-base font-semibold ${toneOf(realizedNetPnl)}`}>
              <Amount>{signedMoney(realizedNetPnl)}</Amount>
            </strong>
          </p>
        )}
      </section>
    );
  }

  const proximity = Number(summary.maxLiquidationProximity || 0);
  const risk = riskClasses(proximity);

  return (
    <section
      aria-label="Resumen de Apalancar"
      className="grid gap-6 rounded-xl border border-zinc-800 bg-zinc-900/50 p-6 md:grid-cols-2 md:gap-10"
    >
      <div>
        <h3 className="text-sm font-medium text-zinc-400">Latente en CFD</h3>
        <div className={`mt-1 whitespace-nowrap text-4xl font-bold tracking-tight tabular-nums ${toneOf(unrealizedNetPnl)}`}>
          <Amount>{signedMoney(unrealizedNetPnl)}</Amount>
        </div>
        <p className="mt-1 text-sm tabular-nums text-zinc-500">
          <span className={toneOf(summary.unrealizedRoi)}>{formatSignedPercent(summary.unrealizedRoi)}</span> sobre{' '}
          <Amount>{money(summary.marginInvested)}</Amount> de garantía · {openCount}{' '}
          {openCount === 1 ? 'posición abierta' : 'posiciones abiertas'}
        </p>

        <div className="mt-5 flex items-baseline justify-between gap-4">
          <span className="text-sm text-zinc-400">Riesgo de liquidación{openCount > 1 && ', la peor posición'}</span>
          <strong className={`tabular-nums ${risk.text}`}>{formatPercent(proximity, 0)}</strong>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800">
          <div className={`h-full rounded-full ${risk.bar}`} style={{ width: `${Math.max(1, Math.min(proximity, 100))}%` }} />
        </div>
        <p className="mt-1.5 text-xs tabular-nums text-zinc-500">
          {summary.positionsAtRisk} en zona de peligro (desde el 75 %) · se liquida al perder el {formatPercent(liquidationLevel * 100, 0)} de la garantía
        </p>
      </div>

      <dl className="divide-y divide-zinc-800 self-center">
        <SummaryRow label="Exposición" hint="garantía × apalancamiento">
          <Amount>{money(summary.totalExposure)}</Amount>
        </SummaryRow>
        <SummaryRow label="Swap acumulado" hint="coste por noche, ya restado">
          <Amount>{money(summary.swapAccrued)}</Amount>
        </SummaryRow>
        <SummaryRow
          label="Ya realizado"
          hint={describeCloses(closedCount, winningClosed)}
          tone={closedCount > 0 ? toneOf(realizedNetPnl) : 'text-zinc-500'}
        >
          <Amount>{signedMoney(realizedNetPnl)}</Amount>
        </SummaryRow>
        <SummaryRow label="Liquidaciones">{liquidations}</SummaryRow>
      </dl>
    </section>
  );
}
