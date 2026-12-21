'use client';

import Amount from '../Amount';

import { useState, Fragment } from 'react';
import { formatCurrency, formatHoldingTime, formatPercent, formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';
import { CLOSE_REASON_LABELS } from '@/lib/utils/leverage';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import AssetTypeBadge from './AssetTypeBadge';
import { BODY_ROW, CARD_ITEM, CARD_LIST, HEAD_ROW, TD_NUM, TD_TEXT, TH_NUM, TH_TEXT } from './tableStyles';

const formatTradeDate = (date) =>
  new Date(date).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

/**
 * @param {{ data: Array<object>, eurUsd?: number }} props - la API de análisis entrega los importes
 *   en EUR; con `eurUsd` (dólares por euro) se enseñan en la moneda principal (Perfil).
 */
export default function ClosedPositionsTable({ data, eurUsd }) {
  const [expanded, setExpanded] = useState({});
  const { currency, fromEur } = useMainCurrency();
  // Sin tipo de cambio no se puede pasar a dólares: se quedan en euros, como llegan
  const target = Number(eurUsd) > 0 ? currency : 'EUR';
  const toTarget = (eur) => (target === 'EUR' ? Number(eur) || 0 : fromEur(eur, eurUsd));
  const money = (eur) => formatCurrency(toTarget(eur), target);
  const signedMoney = (eur) => formatSignedCurrency(toTarget(eur), target);

  const toggleExpanded = (ticker) => {
    setExpanded((prev) => ({ ...prev, [ticker]: !prev[ticker] }));
  };

  if (!data || data.length === 0) {
    return (
      <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
        <h3 className="text-white text-lg font-semibold mb-4">Posiciones Cerradas por Ticker</h3>
        <p className="text-zinc-400 text-center py-8">No hay posiciones cerradas aún</p>
      </div>
    );
  }

  const getAssetColor = (type) => {
    if (type === 'CRYPTO') return 'bg-yellow-600';
    return 'bg-blue-500';
  };

  const getTradeLabel = (trade) => {
    if (!trade.leveraged) return null;
    const direction = trade.direction === 'SHORT' ? 'Corto' : 'Largo';
    return `${direction} x${trade.leverage}${trade.closeReason ? ` · ${CLOSE_REASON_LABELS[trade.closeReason] || trade.closeReason}` : ''}`;
  };

  const pill = (value, positive, text) => (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-semibold tabular-nums ${
      positive ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'
    }`}>
      {text}
    </span>
  );

  const gainClass = (value) => (value >= 0 ? 'text-green-500' : 'text-red-500');

  /** Botón para desplegar las operaciones de un ticker (solo si hay más de una o alguna es CFD) */
  const canExpand = (position) => position.totalTrades > 1 || (position.leveragedTrades || 0) > 0;
  const renderToggle = (position, className) => (
    <button
      type="button"
      onClick={() => toggleExpanded(position.ticker)}
      className={`text-zinc-400 hover:text-white transition-colors ${className}`}
      aria-label={expanded[position.ticker] ? 'Ocultar operaciones' : 'Ver operaciones'}
      aria-expanded={Boolean(expanded[position.ticker])}
    >
      {expanded[position.ticker] ? '▾' : '▸'}
    </button>
  );

  /** Ticker, tipo y número de CFD incluidos */
  const renderIdentity = (position) => {
    const leveragedCount = position.leveragedTrades || 0;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <div className={`w-2 h-2 rounded-full ${getAssetColor(position.type)}`} />
        <span className="text-white font-semibold">{position.ticker}</span>
        <AssetTypeBadge type={position.type} />
        {leveragedCount > 0 && (
          <span
            className="text-[10px] font-semibold uppercase tracking-wide text-fuchsia-300/80"
            title="Operaciones apalancadas incluidas en los totales (garantía como invertido, P&L neto de comisiones y swap)"
          >
            {leveragedCount} CFD
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
      <h3 className="text-white text-lg font-semibold mb-4">Posiciones Cerradas por Ticker</h3>

      {/* Móvil: una tarjeta por ticker. La tabla de once columnas obligaba a deslizar a lo ancho. */}
      <ul className={CARD_LIST}>
        {data.map((position) => (
          <li key={position.ticker} className={CARD_ITEM}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {canExpand(position) && renderToggle(position, '-ml-1 px-1')}
                  {renderIdentity(position)}
                </div>
                <div className="mt-1 text-xs tabular-nums text-zinc-400">
                  {position.totalTrades} {position.totalTrades === 1 ? 'operación' : 'operaciones'} · invertido{' '}
                  <Amount>{money(position.totalInvested)}</Amount>
                </div>
                <div className="mt-0.5 text-xs tabular-nums text-zinc-500">
                  Win rate {formatPercent(position.winRate, 0)} ({position.winningTrades}/{position.losingTrades}) ·{' '}
                  {formatHoldingTime(position.avgHoldingDays || 0)}
                </div>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <div className={`font-semibold ${gainClass(position.totalGainLoss)}`}>
                  <Amount>{signedMoney(position.totalGainLoss)}</Amount>
                </div>
                <div className="mt-1">{pill(position.roi, position.roi >= 0, formatSignedPercent(position.roi))}</div>
              </div>
            </div>

            {expanded[position.ticker] && (position.trades || []).length > 0 && (
              <ul className="mt-3 space-y-2 rounded-lg bg-zinc-900/60 p-3">
                {position.trades.map((trade, tIndex) => (
                  <li key={`${position.ticker}-trade-${tIndex}`} className="flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0 text-zinc-400">
                      <div className="flex items-center gap-2 text-zinc-300">
                        <span className={`w-1.5 h-1.5 rounded-full ${trade.leveraged ? 'bg-fuchsia-400' : 'bg-zinc-600'}`} />
                        {formatTradeDate(trade.date)} · {trade.leveraged ? 'CFD' : 'Venta'}
                      </div>
                      {getTradeLabel(trade) && <div className="pl-3.5 text-[11px] text-fuchsia-300/80">{getTradeLabel(trade)}</div>}
                      <div className="mt-0.5 pl-3.5 tabular-nums">
                        <Amount>{money(trade.invested || 0)}</Amount> → <Amount>{money(trade.revenue || 0)}</Amount> ·{' '}
                        {formatHoldingTime(trade.holdingDays || 0)}
                      </div>
                    </div>
                    <div className={`shrink-0 text-right font-semibold tabular-nums ${gainClass(trade.gainLoss)}`}>
                      <Amount>{signedMoney(trade.gainLoss)}</Amount>
                      <div className="font-normal">{formatSignedPercent(trade.roi || 0)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH_TEXT}>Ticker</th>
              <th className={TH_TEXT}>Tipo</th>
              <th className={TH_NUM}>Operaciones</th>
              <th className={TH_NUM}>Invertido</th>
              <th className={TH_NUM}>Total vendido</th>
              <th className={TH_NUM}>Ganancia total</th>
              <th className={TH_NUM}>Ganancia media</th>
              <th className={TH_NUM}>ROI</th>
              <th className={TH_NUM}>Tiempo de posesión</th>
              <th className={TH_NUM}>Win rate</th>
              <th className={TH_NUM}>G/P</th>
            </tr>
          </thead>
          <tbody>
            {data.map((position) => {
              const rowKey = position.ticker;
              return (
              <Fragment key={rowKey}>
                <tr className={BODY_ROW}>
                  <td className={`${TD_TEXT} py-4 relative ${canExpand(position) ? 'pl-8' : ''}`}>
                    {canExpand(position) && renderToggle(position, 'absolute left-1 top-1/2 -translate-y-1/2')}
                    {renderIdentity(position)}
                  </td>
                  <td className={`${TD_TEXT} py-4`}>
                    <AssetTypeBadge type={position.type} />
                  </td>
                  <td className={`${TD_NUM} py-4 text-white`}>
                    {position.totalTrades}
                  </td>
                  <td className={`${TD_NUM} py-4 text-zinc-300`}>
                    <Amount>{money(position.totalInvested)}</Amount>
                  </td>
                  <td className={`${TD_NUM} py-4 text-zinc-300`}>
                    <Amount>{money(position.totalRevenue)}</Amount>
                  </td>
                  <td className={`${TD_NUM} py-4 font-semibold ${gainClass(position.totalGainLoss)}`}>
                    <Amount>{signedMoney(position.totalGainLoss)}</Amount>
                  </td>
                  <td className={`${TD_NUM} py-4 ${gainClass(position.avgGainPerTrade)}`}>
                    <Amount>{signedMoney(position.avgGainPerTrade)}</Amount>
                  </td>
                  <td className={`${TD_NUM} py-4`}>
                    {pill(position.roi, position.roi >= 0, formatSignedPercent(position.roi))}
                  </td>
                  <td className={`${TD_NUM} py-4 text-zinc-300`}>
                    {formatHoldingTime(position.avgHoldingDays || 0)}
                  </td>
                  <td className={`${TD_NUM} py-4`}>
                    {pill(position.winRate, position.winRate >= 50, formatPercent(position.winRate, 0))}
                  </td>
                  <td className={`${TD_NUM} py-4 text-zinc-400 text-sm`}>
                    <span className="text-green-500">{position.winningTrades}</span>
                    /
                    <span className="text-red-500">{position.losingTrades}</span>
                  </td>
                </tr>

                {expanded[rowKey] && (position.trades || []).length > 0 && (
                  (position.trades || []).map((trade, tIndex) => (
                    <tr key={`${rowKey}-trade-${tIndex}`} className={trade.leveraged ? 'bg-fuchsia-500/5' : 'bg-zinc-900/40'}>
                      <td className={`${TD_TEXT} py-2 pl-12 text-zinc-300 text-sm`}>
                        <div className="flex items-center gap-2">
                          <div className={`w-1.5 h-1.5 rounded-full ${trade.leveraged ? 'bg-fuchsia-400' : 'bg-zinc-600'}`} />
                          {formatTradeDate(trade.date)}
                        </div>
                        {getTradeLabel(trade) && (
                          <div className="pl-3.5 text-[11px] text-fuchsia-300/80">{getTradeLabel(trade)}</div>
                        )}
                      </td>
                      <td className={`${TD_TEXT} py-2 text-sm`}>
                        {trade.leveraged ? <span className="text-fuchsia-300">CFD</span> : <AssetTypeBadge type={position.type} />}
                      </td>
                      <td className={`${TD_NUM} py-2 text-white text-sm`}>1</td>
                      <td className={`${TD_NUM} py-2 text-sm text-zinc-300`}>
                        <Amount>{money(trade.invested || 0)}</Amount>
                      </td>
                      <td className={`${TD_NUM} py-2 text-sm text-zinc-300`}>
                        <Amount>{money(trade.revenue || 0)}</Amount>
                      </td>
                      <td className={`${TD_NUM} py-2 text-sm font-semibold ${gainClass(trade.gainLoss)}`}>
                        <Amount>{signedMoney(trade.gainLoss)}</Amount>
                      </td>
                      <td className={`${TD_NUM} py-2 text-sm ${gainClass(trade.gainLoss)}`}>
                        <Amount>{signedMoney(trade.gainLoss)}</Amount>
                      </td>
                      <td className={`${TD_NUM} py-2 text-sm`}>
                        {pill(trade.roi, (trade.roi || 0) >= 0, formatSignedPercent(trade.roi || 0))}
                      </td>
                      <td className={`${TD_NUM} py-2 text-zinc-300 text-sm`}>{formatHoldingTime(trade.holdingDays || 0)}</td>
                      <td className={`${TD_NUM} py-2 text-sm text-zinc-500`}>—</td>
                      <td className={`${TD_NUM} py-2 text-sm text-zinc-500`}>—</td>
                    </tr>
                  ))
                )}
              </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
