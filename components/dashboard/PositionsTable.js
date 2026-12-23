'use client';

import Amount from '../Amount';
import { ExternalLinkIcon } from '../icons';
import AssetTypeBadge from './AssetTypeBadge';
import { BODY_ROW, CARD_ITEM, CARD_LIST, HEAD_ROW, TD_NUM, TD_TEXT, TH_NUM, TH_TEXT } from './tableStyles';

import { Fragment, useState } from 'react';
import {
  formatCurrency,
  formatHoldingTime,
  formatPrice,
  formatQuantity,
  formatSignedCurrency,
  formatSignedPercent as formatPercent,
  formatUsd,
} from '@/lib/utils/formatters';
import { tradingViewUrl } from '@/lib/utils/tradingView';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';

/** Icono junto al ticker que abre la ficha del activo en TradingView en otra pestaña */
function TradingViewLink({ position }) {
  const href = tradingViewUrl(position.ticker, position.type);
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="Ver en TradingView"
      aria-label={`Ver ${position.ticker} en TradingView (se abre en otra pestaña)`}
      className="-m-1 inline-flex shrink-0 rounded p-1 text-zinc-500 outline-none transition-colors hover:text-sky-300 focus-visible:text-sky-300 focus-visible:ring-1 focus-visible:ring-zinc-500"
    >
      <ExternalLinkIcon className="h-3.5 w-3.5" />
    </a>
  );
}

/**
 * @param {{ data: Array<object>, eurUsd?: number }} props - `eurUsd`: dólares por euro, para enseñar
 *   los importes en la moneda principal (Perfil), como el resto de la Vista General. Los precios
 *   siguen en dólares, su moneda de cotización.
 */
export default function PositionsTable({ data, eurUsd }) {
  const [expanded, setExpanded] = useState({});
  const { currency, fromUsd } = useMainCurrency();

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

  // Los importes (en USD en los datos) se enseñan en la moneda principal; sin tipo de cambio, en dólares
  const inUsd = currency === 'USD' || !(Number(eurUsd) > 0);
  const money = (usd) => (inUsd ? formatUsd(usd) : formatCurrency(fromUsd(usd, eurUsd), currency));
  const signedMoney = (usd) =>
    inUsd ? formatSignedCurrency(usd, 'USD') : formatSignedCurrency(fromUsd(usd, eurUsd), currency);

  const percentPill = (percent) => (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-semibold tabular-nums ${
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
  // Media simple de la columna "Desde": cada posición cuenta igual, sea cual sea su tamaño
  const averageHoldingDays = Math.round(
    sortedData.reduce((sum, p) => sum + (p.avgHoldingDays || 0), 0) / sortedData.length
  );

  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
      <h3 className="text-white text-lg font-semibold mb-4">Posiciones Detalladas</h3>

      {/* Móvil: una tarjeta por posición. La tabla de nueve columnas obligaba a deslizar a lo
          ancho y dejaba fuera de la pantalla el valor y el resultado. */}
      <ul className={CARD_LIST}>
        {sortedData.map((position) => {
          const openLots = position.openLots || [];
          const isExpanded = Boolean(expanded[position.ticker]);
          const noPrice = position.hasPrice === false;

          return (
            <li key={position.ticker} className={CARD_ITEM}>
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
                    <TradingViewLink position={position} />
                    <AssetTypeBadge type={position.type} />
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-zinc-400">
                    <Amount>{formatQuantity(position.quantity)}</Amount> ·{' '}
                    {noPrice ? <span className="text-amber-300">Sin precio</span> : formatPrice(position.currentPrice)}
                  </div>
                  <div className="mt-0.5 text-xs tabular-nums text-zinc-500">
                    Medio {formatPrice(position.avgBuyPrice)} · {formatHoldingTime(position.avgHoldingDays || 0)}
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="font-semibold text-white">
                    <Amount>{money(position.currentValue)}</Amount>
                  </div>
                  {noPrice ? (
                    <div className="text-[11px] text-zinc-500">a coste</div>
                  ) : (
                    <>
                      <div className={`mt-0.5 text-sm font-semibold ${position.gainLoss >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                        <Amount>{signedMoney(position.gainLoss)}</Amount>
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
                        <div className="mt-0.5 tabular-nums">
                          <Amount>{formatQuantity(lot.quantity)}</Amount> × {formatPrice(lot.pricePerUnit)} ·{' '}
                          {formatHoldingTime(lot.holdingDays || 0)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="font-semibold text-white">
                          <Amount>{money(lot.currentValue)}</Amount>
                        </div>
                        {!noPrice && (
                          <div className={`mt-0.5 font-semibold ${lot.gainLoss >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                            <Amount>{signedMoney(lot.gainLoss)}</Amount> · {formatPercent(lot.gainLossPercent)}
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
        <li className="flex items-start justify-between gap-3 border-t border-zinc-700 pt-3">
          <div>
            <div className="text-lg font-bold text-white">Total</div>
            <div className="mt-0.5 text-xs tabular-nums text-zinc-500">
              Desde · promedio {formatHoldingTime(averageHoldingDays)}
            </div>
          </div>
          <div className="text-right tabular-nums">
            <div className="text-lg font-bold text-white">
              <Amount>{money(totalCurrentValue)}</Amount>
            </div>
            <div className={`mt-0.5 text-sm font-bold ${totalGainLoss >= 0 ? 'text-green-500' : 'text-red-500'}`}>
              <Amount>{signedMoney(totalGainLoss)}</Amount>
            </div>
            <div className="mt-1">{percentPill(totalGainLossPercent)}</div>
          </div>
        </li>
      </ul>

      <div className="hidden overflow-x-auto md:block">
        {/* Por debajo de 1280 px, columnas más juntas para que quepa sin deslizar */}
        <table className="w-full max-xl:[&_:is(td,th):not(:first-child)]:px-1.5">
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH_TEXT}>Activo</th>
              <th className={TH_NUM}>Cantidad</th>
              <th className={TH_NUM}>Precio medio</th>
              <th className={TH_NUM}>Precio actual</th>
              <th className={TH_NUM}>Valor</th>
              <th className={TH_NUM}>Resultado</th>
              <th className={TH_NUM}>ROI</th>
              <th className={TH_NUM}>Desde</th>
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
                  <tr className={BODY_ROW}>
                    <td className={`${TD_TEXT} relative py-4 ${openLots.length > 0 ? 'pl-8' : ''}`}>
                      {openLots.length > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleExpanded(position.ticker)}
                          className="absolute left-1 top-1/2 -translate-y-1/2 text-zinc-400 transition-colors hover:text-white"
                          aria-label={isExpanded ? 'Ocultar compras' : 'Ver compras'}
                          aria-expanded={isExpanded}
                        >
                          {isExpanded ? '▾' : '▸'}
                        </button>
                      )}
                      <div className="flex items-center gap-2">
                        <div className={`w-2 h-2 rounded-full ${getAssetColor(position)}`}></div>
                        <span className="text-white font-semibold">{position.ticker}</span>
                        <TradingViewLink position={position} />
                        <AssetTypeBadge type={position.type} />
                      </div>
                      {position.name && position.name !== position.ticker && (
                        <div className="mt-0.5 max-w-52 truncate pl-4 text-xs text-zinc-500" title={position.name}>
                          {position.name}
                        </div>
                      )}
                    </td>
                    <td className={`${TD_NUM} py-4 text-zinc-300`}>
                      <Amount>
                        {formatQuantity(position.quantity)}
                      </Amount>
                    </td>
                    <td className={`${TD_NUM} py-4 text-zinc-300`}>
                      {formatPrice(position.avgBuyPrice)}
                    </td>
                    <td className={`${TD_NUM} py-4 text-zinc-300`}>
                      {noPrice ? (
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-amber-500/10 text-amber-300 border border-amber-500/20"
                          title="Todavía no hay precio de mercado para este activo"
                        >
                          Sin precio
                        </span>
                      ) : (
                        formatPrice(position.currentPrice)
                      )}
                    </td>
                    <td className={`${TD_NUM} py-4 text-white font-semibold`}>
                      <Amount>{money(position.currentValue)}</Amount>
                      {noPrice && <div className="text-[11px] font-normal text-zinc-500">a coste</div>}
                    </td>
                    {noPrice ? (
                      <>
                        <td className={`${TD_NUM} py-4 text-zinc-500`}>—</td>
                        <td className={`${TD_NUM} py-4 text-zinc-500`}>—</td>
                      </>
                    ) : (
                      <>
                        <td className={`${TD_NUM} py-4 font-semibold ${
                          position.gainLoss >= 0 ? 'text-green-500' : 'text-red-500'
                        }`}>
                          <Amount>{signedMoney(position.gainLoss)}</Amount>
                        </td>
                        <td className={`${TD_NUM} py-4`}>{percentPill(position.gainLossPercent)}</td>
                      </>
                    )}
                    <td className={`${TD_NUM} py-4 text-zinc-400`}>
                      {formatHoldingTime(position.avgHoldingDays || 0)}
                    </td>
                  </tr>

                  {isExpanded && openLots.length > 0 &&
                    openLots.map((lot, lotIndex) => (
                      <tr key={`${position.ticker}-lot-${lotIndex}`} className="bg-zinc-900/40">
                        <td className={`${TD_TEXT} py-2 pl-12`}>
                          <div className="text-zinc-300 text-sm font-medium">Compra</div>
                          <div className="text-xs text-zinc-500">{formatDate(lot.date)}</div>
                        </td>
                        <td className={`${TD_NUM} py-2 text-zinc-300 text-sm`}>
                          <Amount>
                            {formatQuantity(lot.quantity)}
                          </Amount>
                        </td>
                        <td className={`${TD_NUM} py-2 text-zinc-300 text-sm`}>
                          {formatPrice(lot.pricePerUnit)}
                        </td>
                        <td className={`${TD_NUM} py-2 text-zinc-300 text-sm`}>
                          {noPrice ? '—' : formatPrice(position.currentPrice)}
                        </td>
                        <td className={`${TD_NUM} py-2 text-white text-sm font-semibold`}>
                          <Amount>{money(lot.currentValue)}</Amount>
                        </td>
                        {noPrice ? (
                          <>
                            <td className={`${TD_NUM} py-2 text-sm text-zinc-500`}>—</td>
                            <td className={`${TD_NUM} py-2 text-sm text-zinc-500`}>—</td>
                          </>
                        ) : (
                          <>
                            <td className={`${TD_NUM} py-2 text-sm font-semibold ${
                              lot.gainLoss >= 0 ? 'text-green-500' : 'text-red-500'
                            }`}>
                              <Amount>{signedMoney(lot.gainLoss)}</Amount>
                            </td>
                            <td className={`${TD_NUM} py-2 text-sm`}>{percentPill(lot.gainLossPercent)}</td>
                          </>
                        )}
                        <td className={`${TD_NUM} py-2 text-zinc-400 text-sm`}>
                          {formatHoldingTime(lot.holdingDays || 0)}
                        </td>
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-zinc-700 text-lg">
              <td className={`${TD_TEXT} py-4 text-white font-bold`}>Total</td>
              <td colSpan="3"></td>
              <td className={`${TD_NUM} py-4 text-white font-bold`}>
                <Amount>{money(totalCurrentValue)}</Amount>
              </td>
              <td className={`${TD_NUM} py-4 font-bold ${
                totalGainLoss >= 0
                  ? 'text-green-500'
                  : 'text-red-500'
              }`}>
                <Amount>{signedMoney(totalGainLoss)}</Amount>
              </td>
              <td className={`${TD_NUM} py-4`}>{percentPill(totalGainLossPercent)}</td>
              <td className={`${TD_NUM} py-4 text-base text-zinc-300`}>
                {formatHoldingTime(averageHoldingDays)}
                <div className="text-[11px] text-zinc-500">promedio</div>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
