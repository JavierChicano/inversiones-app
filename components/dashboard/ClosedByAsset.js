'use client';

import { useState } from 'react';
import Amount from '../Amount';
import { assetTypeLabel } from './AssetTypeBadge';
import {
  formatCurrency,
  formatDate,
  formatHoldingTimeLong,
  formatSignedCurrency,
  formatSignedPercent,
} from '@/lib/utils/formatters';
import { CLOSE_REASON_LABELS } from '@/lib/utils/leverage';

const DATE = { day: 'numeric', month: 'short', year: 'numeric' };
const toneOf = (value) => (value >= 0 ? 'text-green-400' : 'text-red-400');
const held = (days) => (days < 1 ? 'menos de un día' : formatHoldingTimeLong(days));

/** «Venta», o «CFD largo x5» con el motivo si no se cerró a mano */
function closeLabel({ leveraged, direction, leverage, closeReason }) {
  if (!leveraged) return 'Venta';
  const reason = closeReason && closeReason !== 'MANUAL' ? ` · ${CLOSE_REASON_LABELS[closeReason] || closeReason}` : '';
  return `CFD ${direction === 'SHORT' ? 'corto' : 'largo'} x${leverage}${reason}`;
}

/**
 * Resultado de cada activo, de mejor a peor, con su barra a un lado u otro del cero. Al pulsar en uno
 * salen sus cierres.
 *
 * @param {{ assets: ReturnType<typeof import('@/lib/utils/closedAnalysis').groupByAsset>, month: string|null,
 *   onClearMonth: () => void, fromEur: (eur: number) => number, currency: 'EUR'|'USD' }} props -
 *   `month`: el mes al que se limita la lista, 'YYYY-MM'
 */
export default function ClosedByAsset({ assets, month, onClearMonth, fromEur, currency }) {
  const [expanded, setExpanded] = useState({});
  const money = (eur) => formatCurrency(fromEur(eur), currency);
  const signedMoney = (eur) => formatSignedCurrency(fromEur(eur), currency);

  // El cero se coloca según la mayor ganancia y la mayor pérdida: las dos partes van en la misma escala
  const best = Math.max(0, ...assets.map(({ gainLoss }) => gainLoss));
  const worst = Math.max(0, ...assets.map(({ gainLoss }) => -gainLoss));
  const range = best + worst || 1;
  const zero = (worst / range) * 100;

  return (
    <section aria-label="Por activo" className="rounded-xl border border-zinc-800 bg-zinc-900/50">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3.5">
        <div>
          <h3 className="font-semibold text-white">Por activo</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            {month
              ? `Solo ${new Date(`${month}-15T12:00:00`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}`
              : 'Pulsa en uno para ver sus cierres'}
          </p>
        </div>
        {month && (
          <button type="button" onClick={onClearMonth} className="text-sm text-zinc-400 transition-colors hover:text-white">
            Ver todos
          </button>
        )}
      </div>

      <ul className="divide-y divide-zinc-800/60">
        {assets.map(({ ticker, type, trades, leveragedCount, invested, revenue, gainLoss, roi, avgHoldingDays }) => {
          const isOpen = Boolean(expanded[ticker]);
          const width = (Math.abs(gainLoss) / range) * 100;
          return (
            <li key={ticker} data-asset={ticker}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setExpanded((prev) => ({ ...prev, [ticker]: !isOpen }))}
                className="grid w-full cursor-pointer grid-cols-[6.5rem_minmax(0,1fr)_6.5rem] items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-zinc-800/30 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-zinc-300 sm:grid-cols-[11rem_minmax(0,1fr)_6.5rem]"
              >
                <span className="flex gap-2">
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform ${isOpen ? 'rotate-90' : ''}`}>
                    <path d="M7 5l6 5-6 5V5z" />
                  </svg>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-white">{ticker}</span>
                    <span className="block whitespace-nowrap text-xs text-zinc-500">
                      <span className="hidden sm:inline">{assetTypeLabel(type)} · </span>
                      {trades.length} {trades.length === 1 ? 'cierre' : 'cierres'}
                      {leveragedCount > 0 && <span className="hidden sm:inline"> · {leveragedCount} CFD</span>}
                    </span>
                  </span>
                </span>
                <span className="relative block h-4">
                  <span className="absolute -inset-y-1 w-px bg-zinc-700" style={{ left: `${zero}%` }} />
                  <span
                    data-bar
                    className={`absolute inset-y-0 min-w-0.5 ${gainLoss >= 0 ? 'rounded-r bg-green-500' : 'rounded-l bg-red-500'}`}
                    style={gainLoss >= 0 ? { left: `${zero}%`, width: `${width}%` } : { right: `${100 - zero}%`, width: `${width}%` }}
                  />
                </span>
                <span className="whitespace-nowrap text-right tabular-nums">
                  <span className={`block text-sm font-semibold ${toneOf(gainLoss)}`}><Amount>{signedMoney(gainLoss)}</Amount></span>
                  <span className="block text-xs text-zinc-500">{formatSignedPercent(roi)}</span>
                </span>
              </button>

              {isOpen && (
                <div className="border-t border-zinc-800/60 bg-zinc-950/40 py-1 pl-9 pr-4 tabular-nums">
                  {trades.length > 1 && (
                    <p className="py-2 text-xs text-zinc-400">
                      Comprado <Amount>{money(invested)}</Amount> · vendido <Amount>{money(revenue)}</Amount> · tiempo medio {held(avgHoldingDays)}
                    </p>
                  )}
                  <ul className="divide-y divide-zinc-800/60">
                    {trades.map((trade, index) => (
                      <li key={index} className="flex items-center justify-between gap-3 py-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap gap-x-1.5 text-sm text-white">
                            <span className="whitespace-nowrap"><Amount>{money(trade.invested)}</Amount></span>
                            <span className="whitespace-nowrap"><span className="text-zinc-500">→</span> <Amount>{money(trade.revenue)}</Amount></span>
                          </div>
                          <div className="mt-0.5 text-xs text-zinc-500">
                            {formatDate(trade.date, DATE)} · {closeLabel(trade)} · {held(trade.holdingDays)}
                          </div>
                        </div>
                        <div className="shrink-0 whitespace-nowrap text-right">
                          <div className={`text-sm font-semibold ${toneOf(trade.gainLoss)}`}><Amount>{signedMoney(trade.gainLoss)}</Amount></div>
                          <div className="mt-0.5 text-xs text-zinc-500">{formatSignedPercent(trade.roi)}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
