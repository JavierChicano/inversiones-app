'use client';

import Amount from '../Amount';
import { formatCurrency, formatDateTime, formatDuration, formatNumber, formatPrice, formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';
import { DEFAULT_EUR_USD_RATE } from '@/lib/utils/currencyExchangeMetrics';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import { CLOSE_REASON_LABELS, DIRECTION_LABELS } from '@/lib/utils/leverage';
import AssetTypeBadge from './AssetTypeBadge';
import { CARD_ITEM, CARD_LIST, HEAD_ROW, TD_NUM, TD_TEXT, TH_NUM, TH_TEXT } from './tableStyles';

function directionBadgeClass(direction) {
  return direction === 'SHORT' ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300';
}

function reasonBadgeClass(reason) {
  if (reason === 'LIQUIDATION') return 'bg-rose-500/15 text-rose-300';
  if (reason === 'STOP_LOSS') return 'bg-amber-500/15 text-amber-300';
  if (reason === 'TAKE_PROFIT') return 'bg-emerald-500/15 text-emerald-300';
  return 'bg-cyan-500/15 text-cyan-300';
}

function pnlClass(value) {
  return value >= 0 ? 'text-emerald-300' : 'text-rose-300';
}

/**
 * Historial de cierres. Los importes se enseñan en la moneda principal (Perfil) con `eurUsd` (al tipo actual, como Análisis);
 * los precios de entrada y cierre, en USD, la moneda de cotización del activo.
 */
export default function LeveragedHistoryTable({ positions = [], eurUsd = DEFAULT_EUR_USD_RATE, onDelete }) {
  // Importes (USD en los datos) en la moneda principal (Perfil); `eurUsd` = dólares por euro
  const { currency, fromUsd } = useMainCurrency();
  const rate = eurUsd > 0 ? eurUsd : DEFAULT_EUR_USD_RATE;
  const money = (usd) => formatCurrency(fromUsd(usd || 0, rate), currency);
  const signedMoney = (usd) => formatSignedCurrency(fromUsd(usd || 0, rate), currency);

  if (positions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-900/30 p-10 text-center">
        <h3 className="text-lg font-semibold text-white">Sin cierres todavía</h3>
        <p className="mt-2 text-sm text-zinc-400">
          Cuando cierres una posición verás aquí el P&amp;L bruto y neto, las comisiones totales y el motivo de cierre.
        </p>
      </div>
    );
  }

  /** Ticker, dirección y tipo de activo; lo comparten la tabla y las tarjetas de móvil */
  const renderIdentity = (position) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-semibold text-white">{position.assetTicker}</span>
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${directionBadgeClass(position.direction)}`}>
        {DIRECTION_LABELS[position.direction] || position.direction} x{formatNumber(position.leverage)}
      </span>
      <AssetTypeBadge type={position.assetType} />
    </div>
  );

  const renderReason = (position) => (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${reasonBadgeClass(position.closeReason)}`}>
      {CLOSE_REASON_LABELS[position.closeReason] || position.closeReason}
    </span>
  );

  /** P&L neto con su ROI */
  const renderNet = (position) => (
    <>
      <div className={`font-semibold ${pnlClass(position.netPnl)}`}>
        <Amount>{signedMoney(position.netPnl)}</Amount>
      </div>
      <div className={`text-xs ${pnlClass(position.roi)}`}>ROI {formatSignedPercent(position.roi)}</div>
    </>
  );

  const renderDelete = (position) => (
    <button type="button" onClick={() => onDelete?.(position)} className="text-[11px] text-zinc-500 transition-colors hover:text-rose-300">
      Eliminar
    </button>
  );

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/40">
      {/* Móvil: una tarjeta por cierre. La tabla de diez columnas obligaba a deslizar a lo ancho. */}
      <ul className={`${CARD_LIST} p-4`}>
        {positions.map((position) => (
          <li key={position.id} className={`${CARD_ITEM} space-y-2`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {renderIdentity(position)}
                <div className="mt-1 text-[11px] text-zinc-500">
                  Cerrada {formatDateTime(position.closedAt)} · {formatDuration(position.openedAt, position.closedAt)}
                </div>
              </div>
              <div className="shrink-0 text-right tabular-nums">{renderNet(position)}</div>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular-nums text-zinc-400">
              <div>
                Garantía <Amount className="text-zinc-200">{money(position.margin)}</Amount>
              </div>
              <div className="text-right">
                {formatPrice(position.entryPrice)} → <span className="text-zinc-200">{formatPrice(position.closePrice)}</span>
              </div>
              <div>
                Comisiones <Amount className="text-amber-300">{money(position.totalFees)}</Amount>
              </div>
              <div className={`text-right ${pnlClass(position.grossPnl)}`}>
                Bruto <Amount>{signedMoney(position.grossPnl)}</Amount>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              {renderReason(position)}
              {renderDelete(position)}
            </div>
            {position.notes && <div className="truncate text-[11px] text-zinc-500" title={position.notes}>{position.notes}</div>}
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="min-w-full text-sm">
          <thead>
            <tr className={`${HEAD_ROW} bg-zinc-950/70`}>
              <th className={TH_TEXT}>Cierre</th>
              <th className={TH_TEXT}>Activo</th>
              <th className={TH_NUM}>Garantía</th>
              <th className={TH_NUM}>Entrada → cierre</th>
              <th className={TH_NUM}>Tiempo</th>
              <th className={TH_NUM}>Comisiones</th>
              <th className={TH_NUM}>P&amp;L bruto</th>
              <th className={TH_NUM}>P&amp;L neto</th>
              <th className={TH_TEXT}>Motivo</th>
              <th className={TH_NUM}>
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {positions.map((position) => (
              <tr key={position.id} className="border-b border-zinc-800/60 text-zinc-200 last:border-b-0">
                <td className={`${TD_TEXT} py-4 align-top text-xs text-zinc-400 whitespace-nowrap`}>
                  <div>{formatDateTime(position.closedAt)}</div>
                  <div className="text-[11px] text-zinc-500">Abierta {formatDateTime(position.openedAt)}</div>
                </td>
                <td className={`${TD_TEXT} py-4 align-top`}>
                  {renderIdentity(position)}
                  <div className="text-xs text-zinc-500">{position.assetName || position.assetTicker}</div>
                </td>
                <td className={`${TD_NUM} py-4 align-top`}>
                  <div className="text-white">
                    <Amount>{money(position.margin)}</Amount>
                  </div>
                  <div className="text-xs text-zinc-500">
                    Exp. <Amount>{money(position.exposure)}</Amount>
                  </div>
                </td>
                <td className={`${TD_NUM} py-4 align-top text-xs text-zinc-300`}>
                  <div>{formatPrice(position.entryPrice)}</div>
                  <div className="text-white">{formatPrice(position.closePrice)}</div>
                </td>
                <td className={`${TD_NUM} py-4 align-top`}>
                  <div className="text-zinc-300">{formatDuration(position.openedAt, position.closedAt)}</div>
                  <div className="text-[11px] text-zinc-500">
                    {position.daysHeld || 0} {position.daysHeld === 1 ? 'noche' : 'noches'} de swap
                  </div>
                </td>
                <td className={`${TD_NUM} py-4 align-top`}>
                  <div className="text-amber-300">
                    <Amount>{money(position.totalFees)}</Amount>
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    swap <Amount>{money(position.swapTotal)}</Amount>
                  </div>
                </td>
                <td className={`${TD_NUM} py-4 align-top ${pnlClass(position.grossPnl)}`}>
                  <Amount>{signedMoney(position.grossPnl)}</Amount>
                </td>
                <td className={`${TD_NUM} py-4 align-top`}>{renderNet(position)}</td>
                <td className={`${TD_TEXT} py-4 align-top`}>
                  {renderReason(position)}
                  {position.notes && <div className="mt-1 max-w-48 truncate text-[11px] text-zinc-500" title={position.notes}>{position.notes}</div>}
                </td>
                <td className={`${TD_NUM} py-4 align-top`}>{renderDelete(position)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
