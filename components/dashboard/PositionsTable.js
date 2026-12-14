'use client';

import Amount from '../Amount';

import { Fragment, useState } from 'react';
import { formatHoldingTime, formatSignedPercent as formatPercent, formatUsd as formatCurrency } from '@/lib/utils/formatters';

export default function PositionsTable({ data }) {
  const [expanded, setExpanded] = useState({});

  if (!data || data.length === 0) {
    return (
      <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
        <h3 className="text-white text-lg font-semibold mb-4">Posiciones Detalladas</h3>
        <p className="text-zinc-400 text-center py-8">
          No hay posiciones abiertas en este momento
        </p>
      </div>
    );
  }

  const formatDate = (date) => {
    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
      return '-';
    }

    return parsedDate.toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const toggleExpanded = (ticker) => {
    setExpanded((prev) => ({
      ...prev,
      [ticker]: !prev[ticker],
    }));
  };

  // Ordenar por % de ganancia (de mayor a menor)
  const sortedData = [...data].sort((a, b) => b.gainLossPercent - a.gainLossPercent);

  // Detectar si es crypto (asumiendo que viene en el objeto position.type)
  const getAssetColor = (position) => {
    // Si el tipo es CRYPTO, devolver color mostaza
    if (position.type === 'CRYPTO') {
      return 'bg-yellow-600'; // Color mostaza
    }
    return 'bg-blue-500'; // Color azul para stocks
  };
  
  const getAssetTypeLabel = (type) => {
    if (type === 'CRYPTO') return 'Crypto';
    if (type === 'FIAT') return 'Forex';
    return 'Stock';
  };
  
  const formatQuantity = (quantity) =>
    quantity.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 8 });

  const percentPill = (percent) => (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-semibold ${
        percent >= 0 ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'
      }`}
    >
      {formatPercent(percent)}
    </span>
  );

  // Calcular el porcentaje total
  const totalInvested = sortedData.reduce((sum, p) => sum + (p.quantity * p.avgBuyPrice), 0);
  const totalGainLoss = sortedData.reduce((sum, p) => sum + p.gainLoss, 0);
  const totalGainLossPercent = totalInvested > 0 ? (totalGainLoss / totalInvested) * 100 : 0;
  const totalCurrentValue = sortedData.reduce((sum, p) => sum + p.currentValue, 0);

  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
      <h3 className="text-white text-lg font-semibold mb-4">Posiciones Detalladas</h3>

      {/* Móvil: una tarjeta por posición. La tabla de nueve columnas obligaba a deslizar a lo
          ancho y dejaba fuera de la pantalla el valor y el resultado. */}
      <ul className="md:hidden">
        {sortedData.map((position) => {
          const openLots = position.openLots || [];
          const isExpanded = Boolean(expanded[position.ticker]);
          const noPrice = position.hasPrice === false;

          return (
            <li key={position.ticker} className="border-b border-zinc-800/50 py-3 first:pt-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {openLots.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleExpanded(position.ticker)}
                        className="-ml-1 px-1 text-zinc-400 transition-colors hover:text-white"
                        aria-label={isExpanded ? 'Ocultar compras' : 'Ver compras'}
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? '▾' : '▸'}
                      </button>
                    )}
                    <span className={`h-2 w-2 shrink-0 rounded-full ${getAssetColor(position)}`} />
                    <span className="font-semibold text-white">{position.ticker}</span>
                    <span className="text-xs text-zinc-500">{getAssetTypeLabel(position.type)}</span>
                  </div>
                  <div className="mt-1 text-xs text-zinc-400">
                    <Amount>{formatQuantity(position.quantity)}</Amount> ·{' '}
                    {noPrice ? <span className="text-amber-300">Sin precio</span> : formatCurrency(position.currentPrice)}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-500">
                    Medio {formatCurrency(position.avgBuyPrice)} · {formatHoldingTime(position.avgHoldingDays || 0)}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-semibold text-white">
                    <Amount>{formatCurrency(position.currentValue)}</Amount>
                  </div>
                  {noPrice ? (
                    <div className="text-[11px] text-zinc-500">a coste</div>
                  ) : (
                    <>
                      <div className={`mt-0.5 text-sm font-semibold ${position.gainLoss >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                        <Amount>{formatCurrency(position.gainLoss)}</Amount>
                      </div>
                      <div className="mt-1">{percentPill(position.gainLossPercent)}</div>
                    </>
                  )}
                </div>
              </div>

              {isExpanded && openLots.length > 0 && (
                <ul className="mt-3 space-y-2 rounded-lg bg-zinc-900/60 p-3">
                  {openLots.map((lot, lotIndex) => (
                    <li key={`${position.ticker}-lot-${lotIndex}`} className="flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0 text-zinc-400">
                        <div className="text-zinc-300">Compra · {formatDate(lot.date)}</div>
                        <div className="mt-0.5">
                          <Amount>{formatQuantity(lot.quantity)}</Amount> × {formatCurrency(lot.pricePerUnit)} ·{' '}
                          {formatHoldingTime(lot.holdingDays || 0)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-semibold text-white">
                          <Amount>{formatCurrency(lot.currentValue)}</Amount>
                        </div>
                        {!noPrice && (
                          <div className={`mt-0.5 font-semibold ${lot.gainLoss >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                            <Amount>{formatCurrency(lot.gainLoss)}</Amount> · {formatPercent(lot.gainLossPercent)}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
        <li className="flex items-start justify-between gap-3 pt-3">
          <span className="text-lg font-bold text-white">Total</span>
          <div className="text-right">
            <div className="text-lg font-bold text-white">
              <Amount>{formatCurrency(totalCurrentValue)}</Amount>
            </div>
            <div className={`mt-0.5 text-sm font-bold ${totalGainLoss >= 0 ? 'text-green-500' : 'text-red-500'}`}>
              <Amount>{formatCurrency(totalGainLoss)}</Amount>
            </div>
            <div className="mt-1">{percentPill(totalGainLossPercent)}</div>
          </div>
        </li>
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead>
            <tr className="border-b border-zinc-800">
              <th className="text-left py-3 px-4 text-zinc-400 font-medium text-sm">Ticker</th>
              <th className="text-center py-3 px-4 text-zinc-400 font-medium text-sm">Tipo</th>
              <th className="text-center py-3 px-4 text-zinc-400 font-medium text-sm">Tiempo Posesión</th>
              <th className="text-center py-3 px-4 text-zinc-400 font-medium text-sm">Cantidad</th>
              <th className="text-center py-3 px-4 text-zinc-400 font-medium text-sm">Precio Medio</th>
              <th className="text-center py-3 px-4 text-zinc-400 font-medium text-sm">Precio Actual</th>
              <th className="text-right py-3 px-4 text-zinc-400 font-medium text-sm">Valor Actual</th>
              <th className="text-right py-3 px-4 text-zinc-400 font-medium text-sm">Ganancia/Pérdida</th>
              <th className="text-right py-3 px-4 text-zinc-400 font-medium text-sm">%</th>
            </tr>
          </thead>
          <tbody>
            {sortedData.map((position) => {
              const openLots = position.openLots || [];
              const isExpanded = Boolean(expanded[position.ticker]);
              // Sin precio de mercado el servidor valora la posición a coste: no hay ganancia
              // ni pérdida que enseñar (antes aparecía como -100 %).
              const noPrice = position.hasPrice === false;

              return (
                <Fragment key={position.ticker}>
                  <tr
                    className="border-b border-zinc-800/50 hover:bg-zinc-800/30 transition-colors"
                  >
                    <td className={`py-4 px-4 relative ${openLots.length > 0 ? 'pl-8' : ''}`}>
                      {openLots.length > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleExpanded(position.ticker)}
                          className="absolute left-1 top-1/2 -translate-y-1/2 text-zinc-400 transition-colors hover:text-white"
                          aria-label={isExpanded ? 'Collapse' : 'Expand'}
                        >
                          {isExpanded ? '▾' : '▸'}
                        </button>
                      )}
                      <div className="flex items-center gap-2">
                        <div className={`w-2 h-2 rounded-full ${getAssetColor(position)}`}></div>
                        <span className="text-white font-semibold">{position.ticker}</span>
                      </div>
                    </td>
                    <td className="py-4 px-4 text-center text-zinc-400 text-sm">
                      {getAssetTypeLabel(position.type)}
                    </td>
                    <td className="py-4 px-4 text-center text-zinc-300">
                      {formatHoldingTime(position.avgHoldingDays || 0)}
                    </td>
                    <td className="py-4 px-4 text-center text-zinc-300">
                      <Amount>
                        {position.quantity.toLocaleString('es-ES', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 8,
                        })}
                      </Amount>
                    </td>
                    <td className="py-4 px-4 text-center text-zinc-300">
                      {formatCurrency(position.avgBuyPrice)}
                    </td>
                    <td className="py-4 px-4 text-center text-zinc-300">
                      {noPrice ? (
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-amber-500/10 text-amber-300 border border-amber-500/20"
                          title="Todavía no hay precio de mercado para este activo"
                        >
                          Sin precio
                        </span>
                      ) : (
                        formatCurrency(position.currentPrice)
                      )}
                    </td>
                    <td className="py-4 px-4 text-right text-white font-semibold">
                      <Amount>{formatCurrency(position.currentValue)}</Amount>
                      {noPrice && <div className="text-[11px] font-normal text-zinc-500">a coste</div>}
                    </td>
                    {noPrice ? (
                      <>
                        <td className="py-4 px-4 text-right text-zinc-500">—</td>
                        <td className="py-4 px-4 text-right text-zinc-500">—</td>
                      </>
                    ) : (
                      <>
                        <td className={`py-4 px-4 text-right font-semibold ${
                          position.gainLoss >= 0 ? 'text-green-500' : 'text-red-500'
                        }`}>
                          <Amount>{formatCurrency(position.gainLoss)}</Amount>
                        </td>
                        <td className="py-4 px-4 text-right">
                          <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-semibold ${
                            position.gainLossPercent >= 0
                              ? 'bg-green-500/10 text-green-500'
                              : 'bg-red-500/10 text-red-500'
                          }`}>
                            {formatPercent(position.gainLossPercent)}
                          </span>
                        </td>
                      </>
                    )}
                  </tr>

                  {isExpanded && openLots.length > 0 &&
                    openLots.map((lot, lotIndex) => (
                      <tr key={`${position.ticker}-lot-${lotIndex}`} className="bg-zinc-900/40">
                        <td className="py-2 px-4 pl-12">
                          <div className="text-zinc-300 text-sm font-medium">{position.ticker}</div>
                          <div className="text-xs text-zinc-500">{formatDate(lot.date)}</div>
                        </td>
                        <td className="py-2 px-4 text-center text-zinc-400 text-sm">Compra</td>
                        <td className="py-2 px-4 text-center text-zinc-300 text-sm">
                          {formatHoldingTime(lot.holdingDays || 0)}
                        </td>
                        <td className="py-2 px-4 text-center text-zinc-300 text-sm">
                          <Amount>
                            {lot.quantity.toLocaleString('es-ES', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 8,
                            })}
                          </Amount>
                        </td>
                        <td className="py-2 px-4 text-center text-zinc-300 text-sm">
                          {formatCurrency(lot.pricePerUnit)}
                        </td>
                        <td className="py-2 px-4 text-center text-zinc-300 text-sm">
                          {noPrice ? '—' : formatCurrency(position.currentPrice)}
                        </td>
                        <td className="py-2 px-4 text-right text-white text-sm font-semibold">
                          <Amount>{formatCurrency(lot.currentValue)}</Amount>
                        </td>
                        {noPrice ? (
                          <>
                            <td className="py-2 px-4 text-right text-sm text-zinc-500">—</td>
                            <td className="py-2 px-4 text-right text-sm text-zinc-500">—</td>
                          </>
                        ) : (
                          <>
                            <td className={`py-2 px-4 text-right text-sm font-semibold ${
                              lot.gainLoss >= 0 ? 'text-green-500' : 'text-red-500'
                            }`}>
                              <Amount>{formatCurrency(lot.gainLoss)}</Amount>
                            </td>
                            <td className="py-2 px-4 text-right text-sm">
                              <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-semibold ${
                                lot.gainLossPercent >= 0
                                  ? 'bg-green-500/10 text-green-500'
                                  : 'bg-red-500/10 text-red-500'
                              }`}>
                                {formatPercent(lot.gainLossPercent)}
                              </span>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-zinc-700 text-lg">
              <td className="py-4 px-4 text-white font-bold">Total</td>
              <td colSpan="5"></td>
              <td className="py-4 px-4 text-right text-white font-bold">
                <Amount>{formatCurrency(totalCurrentValue)}</Amount>
              </td>
              <td className={`py-4 px-4 text-right font-bold ${
                totalGainLoss >= 0
                  ? 'text-green-500'
                  : 'text-red-500'
              }`}>
                <Amount>{formatCurrency(totalGainLoss)}</Amount>
              </td>
              <td className="py-4 px-4 text-right">
                <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-semibold ${
                  totalGainLossPercent >= 0
                    ? 'bg-green-500/10 text-green-500'
                    : 'bg-red-500/10 text-red-500'
                }`}>
                  {formatPercent(totalGainLossPercent)}
                </span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
