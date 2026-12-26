'use client';

import Amount from '../Amount';
import SummaryRow from './SummaryRow';
import {
  formatCurrency,
  formatDurationMinutes,
  formatHoldingTimeLong,
  formatPercent,
  formatSignedCurrency,
  formatSignedPercent,
} from '@/lib/utils/formatters';

const toneOf = (value) => (value >= 0 ? 'text-green-400' : 'text-red-400');
const closes = (count) => `${count} ${count === 1 ? 'cierre' : 'cierres'}`;

/** Total de los cierres con ganancia o con pérdida, en la misma escala */
function SideBar({ label, value, share, color, tone, children }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="text-zinc-400">{label}</span>
        <strong className={`tabular-nums ${tone}`}><Amount>{children}</Amount></strong>
      </div>
      <div className="mt-1.5 h-2.5">
        <div className={`h-full rounded-r ${color}`} style={{ width: `${value > 0 ? Math.max(share, 0.5) : 0}%` }} />
      </div>
    </div>
  );
}

/** Contado o CFD por separado: no se mezclan ni el ROI ni el tiempo, que miden cosas distintas */
function Segment({ title, metrics, time, base, money, signedMoney }) {
  return (
    <div>
      <h4 className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold text-white">{title}</span>
        <span className="tabular-nums text-zinc-500">{metrics.winningTrades} de {metrics.totalTrades} con ganancia</span>
      </h4>
      <dl className="mt-1 divide-y divide-zinc-800">
        <SummaryRow label="Ganado" tone={toneOf(metrics.totalGainLoss)}>
          <Amount>{signedMoney(metrics.totalGainLoss)}</Amount>
        </SummaryRow>
        <SummaryRow label="ROI" hint={<>{base} <Amount>{money(metrics.totalInvested)}</Amount></>} tone={toneOf(metrics.globalROI)}>
          {formatSignedPercent(metrics.globalROI)}
        </SummaryRow>
        <SummaryRow label="Media por cierre" tone={toneOf(metrics.avgGainPerTrade)}>
          <Amount>{signedMoney(metrics.avgGainPerTrade)}</Amount>
        </SummaryRow>
        <SummaryRow label="Tiempo de posesión medio">{time}</SummaryRow>
      </dl>
    </div>
  );
}

/**
 * Resumen de Análisis: lo que suman los aciertos frente a lo que se llevan los fallos y, aparte, el
 * contado y los CFD con su ROI y su tiempo de posesión.
 *
 * @param {{ metrics: object, sides: ReturnType<typeof import('@/lib/utils/closedAnalysis').gainsAgainstLosses>,
 *   fromUsd: (usd: number) => number, fromEur: (eur: number) => number, currency: 'EUR'|'USD' }} props -
 *   `metrics` llega en USD y `sides` en EUR, como los da la API
 */
export default function ClosedSummary({ metrics, sides, fromUsd, fromEur, currency }) {
  const { gained, lost, winners, losers, avgWin, avgLoss, lostShare } = sides;
  const max = Math.max(gained, lost);
  const eur = (value) => formatCurrency(fromEur(value), currency);
  const signedEur = (value) => formatSignedCurrency(fromEur(value), currency);
  const money = (value) => formatCurrency(fromUsd(value), currency);
  const signedMoney = (value) => formatSignedCurrency(fromUsd(value), currency);
  const { spot, leverage } = metrics;
  const hasBoth = spot.totalTrades > 0 && leverage.totalTrades > 0;

  return (
    <section
      aria-label="Resumen de cierres"
      className={`grid gap-6 rounded-xl border border-zinc-800 bg-zinc-900/50 p-6 lg:gap-10 ${hasBoth ? 'xl:grid-cols-2' : 'lg:grid-cols-[3fr_2fr]'}`}
    >
      <div>
        <h3 className="text-sm font-medium text-zinc-400">Ganado al cerrar</h3>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
          <span className={`whitespace-nowrap text-4xl font-bold tracking-tight tabular-nums ${toneOf(metrics.totalGainLoss)}`}>
            <Amount>{signedMoney(metrics.totalGainLoss)}</Amount>
          </span>
          <span className={`whitespace-nowrap text-xl font-semibold tabular-nums ${toneOf(metrics.globalROI)}`}>
            {formatSignedPercent(metrics.globalROI)}
          </span>
        </div>

        <div className="mt-5 space-y-3">
          <SideBar label={`${closes(winners)} con ganancia`} value={gained} share={(gained / max) * 100} color="bg-green-500" tone="text-green-400">
            {signedEur(gained)}
          </SideBar>
          <SideBar label={`${closes(losers)} con pérdida`} value={lost} share={(lost / max) * 100} color="bg-red-500" tone={lost > 0 ? 'text-red-400' : 'text-zinc-500'}>
            {lost > 0 ? signedEur(-lost) : eur(0)}
          </SideBar>
        </div>

        {winners > 0 && losers > 0 && (
          <p className="mt-4 text-sm tabular-nums text-zinc-400">
            Las pérdidas se llevaron el <strong className="text-white">{formatPercent(lostShare, 0)}</strong> de lo ganado. De media ganas{' '}
            <strong className="text-white"><Amount>{eur(avgWin)}</Amount></strong> cuando aciertas y pierdes{' '}
            <strong className="text-white"><Amount>{eur(avgLoss)}</Amount></strong> cuando fallas.
          </p>
        )}
      </div>

      <div className={`grid gap-6 self-center sm:gap-8 ${hasBoth ? 'sm:grid-cols-2' : ''}`}>
        {spot.totalTrades > 0 && (
          <Segment title="Contado" metrics={spot} base="sobre" time={formatHoldingTimeLong(spot.avgHoldingDays)} money={money} signedMoney={signedMoney} />
        )}
        {leverage.totalTrades > 0 && (
          // En CFD se mide con minutos: las operaciones duran horas o minutos
          <Segment
            title="CFD"
            metrics={leverage}
            base="garantía"
            time={formatDurationMinutes(leverage.avgHoldingMinutes).replace(/m$/, ' min')}
            money={money}
            signedMoney={signedMoney}
          />
        )}
      </div>
    </section>
  );
}
