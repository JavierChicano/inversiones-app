'use client';

import { useId } from 'react';
import Amount from '../Amount';
import PositionBars from './PositionBars';
import StockDistributionChart from './StockDistributionChart';
import { DAY_MS } from './progressionRange';
import { usePrivacy } from '@/context/PrivacyContext';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import { performanceSeries, periodPerformance } from '@/lib/utils/periodPerformance';
import { formatCurrency, formatRate, formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';

const SPARK_WIDTH = 150;
const SPARK_HEIGHT = 60; // px: coincide con h-15
const SPARK_MARGIN = 4;

const toneOf = (value) => (value >= 0 ? 'text-green-500' : 'text-red-500');
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/**
 * Rendimiento del periodo punto a punto, medido desde el 0 %: verde por encima, rojo por debajo.
 * El último valor es la cifra que va al lado. Sin más ejes que el cero; se estira a lo ancho.
 */
function Sparkline({ values }) {
  const id = useId();
  const max = Math.max(0, ...values);
  const span = max - Math.min(0, ...values) || 1;
  const yOf = (value) => SPARK_MARGIN + ((max - value) / span) * (SPARK_HEIGHT - 2 * SPARK_MARGIN);
  const zero = yOf(0);
  const points = values
    .map((value, index) => `${((index / (values.length - 1)) * SPARK_WIDTH).toFixed(1)},${yOf(value).toFixed(1)}`)
    .join(' ');

  // La misma curva dos veces, cada una recortada a su lado del cero
  const sides = [
    { key: 'up', y: 0, height: zero, color: '#22c55e' },
    { key: 'down', y: zero, height: SPARK_HEIGHT - zero, color: '#ef4444' },
  ];

  return (
    <div aria-hidden="true" className="flex min-w-0 flex-1 gap-2 @min-[840px]:hidden @min-[1080px]:flex">
      <div className="relative h-15 w-6 shrink-0">
        <span
          className="absolute right-0 -translate-y-1/2 whitespace-nowrap text-[11px] leading-none tabular-nums text-zinc-500"
          style={{ top: `${zero}px` }}
        >
          0 %
        </span>
      </div>
      <svg viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`} preserveAspectRatio="none" className="block h-15 w-0 min-w-0 flex-1">
        {sides.map(({ key, y, height, color }) => (
          <g key={key} clipPath={`url(#${id}-${key})`}>
            <clipPath id={`${id}-${key}`}>
              <rect y={y} width={SPARK_WIDTH} height={height} />
            </clipPath>
            <polygon points={`0,${zero} ${points} ${SPARK_WIDTH},${zero}`} fill={color} opacity="0.18" />
            <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        <line x2={SPARK_WIDTH} y1={zero} y2={zero} stroke="#71717a" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

/** Una cifra del desglose, con su concepto encima y su aclaración debajo */
function Figure({ label, hint, title, tone = 'text-white', children }) {
  return (
    <div title={title}>
      <dt className="text-sm font-medium text-zinc-400">{label}</dt>
      <dd className={`mt-0.5 whitespace-nowrap text-base font-bold tabular-nums @min-[1080px]:text-lg ${tone}`}>{children}</dd>
      <dd className="mt-0.5 text-xs tabular-nums text-zinc-500">{hint}</dd>
    </div>
  );
}

/**
 * Cabecera de la Vista General en una sola tarjeta (propuesta 3.6): valor de la cartera, resultado
 * por posición y últimos 30 días; debajo, las cifras que lo explican, y a la derecha el reparto.
 * El reparto comparte fila mientras la tarjeta mida 840 px; el diseño depende del ancho de la
 * tarjeta y no del de la ventana. Con CFD abiertos, su resultado latente va en una
 * cifra propia: no forma parte del valor de la cartera ni del ROI, pero sí del resultado neto, que
 * así es la suma de las inversiones del Perfil, antes del cambio de divisa.
 *
 * @param {{ stats: object, leverage?: object, positions: Array<object>, eurUsd: number,
 *   progression?: Array<{ date: string, value: number, invested: number, realizedGain?: number }> }} props
 *   `progression` es la serie en USD del rango por defecto (30 días)
 */
export default function PortfolioSummary({ stats, leverage, positions, eurUsd, progression = [] }) {
  const { currency, secondary, pick, pickSecondary, fromUsd } = useMainCurrency();
  const { hidden } = usePrivacy();

  const latent = pick(stats.portfolioTotal) - pick(stats.invested);
  const spotRealized = pick(stats.netTotal);
  const cfdRealized = pick(leverage?.realizedNetPnl);
  const cfdLatent = pick(leverage?.unrealizedNetPnl);
  const cfdOpen = leverage?.openCount ?? 0;
  const cfdClosed = leverage?.closedCount ?? 0;
  const realized = spotRealized + cfdRealized;
  const net = latent + cfdLatent + realized;

  const points = progression
    .filter((point) => Number.isFinite(point.value))
    .map((point) => ({
      time: new Date(point.date).getTime(),
      value: fromUsd(point.value, eurUsd),
      invested: fromUsd(point.invested, eurUsd),
      realized: fromUsd(point.realizedGain, eurUsd),
    }));
  const performance = periodPerformance(points);
  // Con menos de 30 días de historia, el periodo es el que hay
  const days = performance ? Math.min(30, Math.max(1, Math.round((points[points.length - 1].time - points[0].time) / DAY_MS))) : 0;

  const closed = (stats.closedPositions ?? 0) + cfdClosed;
  const closedWinning = (stats.winningTrades ?? 0) + (leverage?.winningClosed ?? 0);
  // El desglose sale al pasar el ratón; con los importes ocultos no, que ahí no hay desenfoque
  const realizedDetail =
    cfdClosed > 0 && !hidden
      ? `Contado ${formatSignedCurrency(spotRealized, currency)} · CFD ${formatSignedCurrency(cfdRealized, currency)}`
      : undefined;

  return (
    <div className="@container">
      <section
        aria-label="Resumen de la cartera"
        className="grid rounded-xl border border-zinc-800 bg-zinc-900/50 p-5 @min-[840px]:grid-cols-[minmax(0,1fr)_16.5rem] @min-[1080px]:grid-cols-[minmax(0,1fr)_21.5rem] @min-[1080px]:px-6 @min-[1340px]:grid-cols-[minmax(0,1fr)_28rem]"
      >
        <div className="flex min-w-0 flex-col justify-between gap-4">
          <div className="flex flex-col gap-4 @min-[640px]:flex-row @min-[640px]:flex-wrap @min-[640px]:items-center @min-[640px]:justify-between @min-[840px]:flex-nowrap @min-[1080px]:gap-7">
            <div className="shrink-0">
              <h3 className="text-sm font-medium text-zinc-400">Valor de la cartera</h3>
              <div className="whitespace-nowrap text-4xl font-bold tracking-tight tabular-nums text-white @min-[840px]:text-3xl @min-[1080px]:text-4xl">
                <Amount>{formatCurrency(pick(stats.portfolioTotal), currency)}</Amount>
              </div>
              <div className="mt-1 whitespace-nowrap text-xs tabular-nums text-zinc-500">
                <Amount>{formatCurrency(pickSecondary(stats.portfolioTotal), secondary)}</Amount> · 1 EUR = {formatRate(eurUsd)} USD
              </div>
            </div>

            <div className="@min-[640px]:w-66 @min-[640px]:shrink-0">
              <PositionBars positions={positions} eurUsd={eurUsd} />
            </div>

            {performance && performance.netGainPct !== null && (
              <div className="flex items-center gap-4 @min-[640px]:basis-full @min-[840px]:basis-auto @min-[1080px]:min-w-0 @min-[1080px]:flex-1">
                <Sparkline values={performanceSeries(points)} />
                <div className="shrink-0">
                  <div className={`font-semibold tabular-nums ${toneOf(performance.netGain)}`}>
                    {formatSignedPercent(performance.netGainPct)}
                  </div>
                  <div className="text-xs text-zinc-500" title="Sin contar aportaciones ni retiradas">
                    {days === 1 ? 'último día' : `últimos ${days} días`}
                  </div>
                </div>
              </div>
            )}
          </div>

          <dl
            className={`grid grid-cols-2 gap-x-4 gap-y-3 border-t border-zinc-800 pt-4 ${
              cfdOpen > 0 ? '@min-[640px]:grid-cols-5' : '@min-[640px]:grid-cols-4'
            }`}
          >
            <Figure label="Invertido" hint={plural(positions.length, 'posición', 'posiciones')}>
              <Amount>{formatCurrency(pick(stats.invested), currency)}</Amount>
            </Figure>
            <Figure label="Latente" hint={`ROI ${formatSignedPercent(stats.roi)}`} tone={toneOf(latent)}>
              <Amount>{formatSignedCurrency(latent, currency)}</Amount>
            </Figure>
            {cfdOpen > 0 && (
              <Figure label="Latente CFD" hint={plural(cfdOpen, 'abierto', 'abiertos')} tone={toneOf(cfdLatent)}>
                <Amount>{formatSignedCurrency(cfdLatent, currency)}</Amount>
              </Figure>
            )}
            <Figure
              label="Realizado"
              title={realizedDetail}
              hint={closed > 0 ? `${closedWinning} de ${plural(closed, 'cierre', 'cierres')} con ganancia` : 'Todavía no hay cierres'}
              tone={toneOf(realized)}
            >
              <Amount>{formatSignedCurrency(realized, currency)}</Amount>
            </Figure>
            <Figure
              label="Resultado neto"
              title="Sin el cambio de divisa. El beneficio real, que lo incluye, está en Perfil"
              hint="latente + realizado"
              tone={toneOf(net)}
            >
              <Amount>{formatSignedCurrency(net, currency)}</Amount>
            </Figure>
          </dl>
        </div>

        <div className="mt-4 min-w-0 border-t border-zinc-800 pt-4 @min-[840px]:mt-0 @min-[840px]:ml-4 @min-[840px]:border-t-0 @min-[840px]:border-l @min-[840px]:pt-0 @min-[840px]:pl-4 @min-[1080px]:ml-6 @min-[1080px]:pl-6">
          <StockDistributionChart data={positions} exchangeRate={eurUsd} />
        </div>
      </section>
    </div>
  );
}
