"use client";

import Amount from "../Amount";
import { useState, useEffect } from "react";
import { calculateCurrencyExchangeMetrics } from "@/lib/utils/currencyExchangeMetrics";
import { formatCurrency, formatRate, formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';
import { BODY_ROW, CARD_ITEM, CARD_LIST, HEAD_ROW, TD_NUM, TD_TEXT, TH_NUM, TH_TEXT } from "./tableStyles";

export default function CurrencyExchangesTable({ exchanges, exchangeMetrics, onDelete, onEdit }) {
  const [openMenuId, setOpenMenuId] = useState(null);
  const fallbackCurrentRate = exchanges.find((exchange) => exchange.currentRate)?.currentRate || 0;
  const computedMetrics = exchangeMetrics || calculateCurrencyExchangeMetrics(exchanges, fallbackCurrentRate);

  // Cerrar el menú al pulsar fuera. Hay un menú por fila en la tabla y otro en la tarjeta de
  // móvil (uno de los dos oculto): se mira si el clic cae dentro de cualquiera de ellos.
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!event.target.closest?.("[data-exchange-menu]")) {
        setOpenMenuId(null);
      }
    };

    if (openMenuId !== null) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [openMenuId]);

  const formatDate = (date) => {
    return new Date(date).toLocaleDateString("es-ES", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  if (exchanges.length === 0) {
    return (
      <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
        <h3 className="text-white text-lg font-semibold mb-4">Cambios de Divisa</h3>
        <p className="text-zinc-400 text-center py-8">No hay cambios de divisa</p>
      </div>
    );
  }

  const eurToUsdExchanges = exchanges.filter((ex) => ex.fromCurrency === "EUR");

  // Fila "Total abiertas": solo lo que sigue abierto según el resumen FIFO (lo ya cerrado con
  // cambios USD->EUR no cuenta). Un 0 legítimo es un 0: no se sustituye por el histórico.
  const {
    openCostEur,
    openCurrentValueEur: openRowValue,
    openUnrealizedEur: openRowDifference,
    openCount,
  } = computedMetrics.summary;
  const hasOpenPosition = openCount > 0 && openCostEur > 0;
  const currentRate = eurToUsdExchanges.length > 0 ? eurToUsdExchanges[0].currentRate : 0;
  // Tipo medio de los USD que quedan abiertos (USD abiertos / coste en EUR)
  const openAvgRate = hasOpenPosition && currentRate > 0 ? (openRowValue * currentRate) / openCostEur : 0;
  const openRowPercentage = hasOpenPosition ? (openRowDifference / openCostEur) * 100 : 0;

  /** Cifras de una fila, compartidas por la tabla y la tarjeta de móvil */
  const rowView = (exchange) => {
    const rowMetrics = computedMetrics.byId.get(exchange.id);
    const isRealized = rowMetrics?.mode === "closed" || exchange.fromCurrency === "USD";
    return {
      isRealized,
      isProfit: (rowMetrics?.differenceEur ?? exchange.difference) > 0,
      currentValueDisplay: rowMetrics?.currentValueEur ?? (isRealized
        ? exchange.amount * exchange.exchangeRate
        : exchange.originalValue / exchange.currentRate),
      differenceDisplay: rowMetrics?.differenceEur ?? exchange.difference,
      percentageDisplay: rowMetrics?.percentage ?? exchange.percentage,
    };
  };

  /** Par de monedas del cambio, con la marca de realizada */
  const renderPair = (exchange, isRealized) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div className="flex items-center gap-2">
        <span className={`font-semibold ${isRealized ? "text-orange-400" : "text-white"}`}>
          {exchange.fromCurrency}
        </span>
        <span className="text-zinc-500">→</span>
        <span className={`font-semibold ${isRealized ? "text-orange-400" : "text-white"}`}>
          {exchange.toCurrency}
        </span>
      </div>
      {isRealized && (
        <span className="px-2 py-1 bg-orange-500/20 text-orange-400 text-xs font-semibold rounded border border-orange-500/50">
          REALIZADA
        </span>
      )}
    </div>
  );

  /** Resultado: porcentaje grande y, debajo, el importe */
  const renderResult = (percentage, difference, isProfit) => (
    <div className="flex flex-col items-end gap-1 tabular-nums">
      <span className={`text-lg font-bold ${isProfit ? "text-green-400" : "text-red-400"}`}>
        {formatSignedPercent(percentage)}
      </span>
      <span className={`text-xs ${isProfit ? "text-green-300" : "text-red-300"}`}>
        <Amount>{formatSignedCurrency(difference, "EUR")}</Amount>
      </span>
    </div>
  );

  /** Menú de acciones de una fila; lo comparten la tabla y las tarjetas de móvil */
  const renderMenu = (exchange) => (
    <div data-exchange-menu className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpenMenuId(openMenuId === exchange.id ? null : exchange.id)}
        className="text-zinc-400 hover:text-white transition-colors p-1"
        aria-label="Acciones del cambio"
      >
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
          <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
        </svg>
      </button>

      {openMenuId === exchange.id && (
        <div className="absolute right-0 mt-2 w-48 bg-zinc-800 border border-zinc-700 rounded-lg shadow-lg z-10 text-left">
          <button
            type="button"
            onClick={() => {
              onEdit(exchange);
              setOpenMenuId(null);
            }}
            className="w-full text-left px-4 py-2 text-sm text-white hover:bg-zinc-700 transition-colors flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            Editar
          </button>
          <button
            type="button"
            onClick={() => {
              onDelete(exchange.id);
              setOpenMenuId(null);
            }}
            className="w-full text-left px-4 py-2 text-sm text-red-400 hover:bg-zinc-700 transition-colors flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
            Borrar
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
      <h3 className="text-white text-lg font-semibold mb-4">Cambios de Divisa</h3>

      {/* Móvil: una tarjeta por cambio. La tabla de ocho columnas obligaba a deslizar a lo ancho. */}
      <ul className={CARD_LIST}>
        {hasOpenPosition && (
          <li className={`${CARD_ITEM} flex items-start justify-between gap-3`}>
            <div className="min-w-0">
              <div className="font-semibold text-white">Total abiertas</div>
              <div className="mt-1 text-xs tabular-nums text-zinc-400">
                Coste <Amount>{formatCurrency(openCostEur, "EUR")}</Amount>
              </div>
              <div className="mt-0.5 text-xs tabular-nums text-zinc-500">
                Tipo medio {openAvgRate > 0 ? formatRate(openAvgRate) : "—"} · actual{" "}
                {currentRate > 0 ? formatRate(currentRate) : "—"}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-semibold tabular-nums text-white">
                <Amount>{formatCurrency(openRowValue, "EUR")}</Amount>
              </div>
              <div className="mt-1">{renderResult(openRowPercentage, openRowDifference, openRowDifference >= 0)}</div>
            </div>
          </li>
        )}

        {exchanges.map((exchange) => {
          const { isRealized, isProfit, currentValueDisplay, differenceDisplay, percentageDisplay } = rowView(exchange);

          return (
            <li key={exchange.id} className={`${CARD_ITEM} ${isRealized ? "opacity-75" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {renderPair(exchange, isRealized)}
                  <div className="mt-1 text-xs tabular-nums text-zinc-400">
                    {formatDate(exchange.date)} · <Amount>{formatCurrency(exchange.amount, exchange.fromCurrency)}</Amount>
                  </div>
                  <div className="mt-0.5 text-xs tabular-nums text-zinc-500">
                    Tipo {formatRate(exchange.exchangeRate)}
                    {isRealized ? "" : ` · actual ${formatRate(exchange.currentRate)}`}
                  </div>
                </div>
                <div className="flex shrink-0 items-start gap-1">
                  <div className="text-right">
                    <div className="font-semibold tabular-nums text-white">
                      <Amount>{formatCurrency(currentValueDisplay, "EUR")}</Amount>
                    </div>
                    <div className="mt-1">{renderResult(percentageDisplay, differenceDisplay, isProfit)}</div>
                  </div>
                  {renderMenu(exchange)}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH_TEXT}>Fecha</th>
              <th className={TH_TEXT}>Cambio</th>
              <th className={TH_NUM}>Cantidad</th>
              <th className={TH_NUM}>Tipo original</th>
              <th className={TH_NUM}>Tipo actual</th>
              <th className={TH_NUM}>Valor actual</th>
              <th className={TH_NUM}>Ganancia/pérdida</th>
              <th className={TH_NUM}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {hasOpenPosition && (
              <tr className="bg-zinc-800/50 border-b-2 border-zinc-700 font-semibold">
                <td className={`${TD_TEXT} py-4 text-white text-sm`}>Total abiertas</td>
                <td className={`${TD_TEXT} py-4 text-zinc-400 text-sm`}>—</td>
                <td className={`${TD_NUM} py-4 text-white font-bold text-sm`}>
                  <Amount>{formatCurrency(openCostEur, "EUR")}</Amount>
                </td>
                <td className={`${TD_NUM} py-4 text-yellow-500 font-bold text-sm`}>
                  {openAvgRate > 0 ? formatRate(openAvgRate) : "—"}
                </td>
                <td className={`${TD_NUM} py-4 text-purple-400 font-bold text-sm`}>
                  {currentRate > 0 ? formatRate(currentRate) : "—"}
                </td>
                <td className={`${TD_NUM} py-4 font-bold text-white text-sm`}>
                  <Amount>{formatCurrency(openRowValue, "EUR")}</Amount>
                </td>
                <td className={`${TD_NUM} py-4 text-sm`}>
                  {renderResult(openRowPercentage, openRowDifference, openRowDifference >= 0)}
                </td>
                <td className={`${TD_NUM} py-4 text-zinc-400 text-sm`}>—</td>
              </tr>
            )}

            {exchanges.map((exchange) => {
              const { isRealized, isProfit, currentValueDisplay, differenceDisplay, percentageDisplay } = rowView(exchange);

              return (
                <tr key={exchange.id} className={`${BODY_ROW} ${isRealized ? "opacity-75" : ""}`}>
                  <td className={`${TD_TEXT} py-4 text-white text-sm whitespace-nowrap`}>{formatDate(exchange.date)}</td>
                  <td className={`${TD_TEXT} py-4`}>{renderPair(exchange, isRealized)}</td>
                  <td className={`${TD_NUM} py-4 text-white font-medium text-sm`}>
                    <Amount>{formatCurrency(exchange.amount, exchange.fromCurrency)}</Amount>
                  </td>
                  <td className={`${TD_NUM} py-4 text-yellow-500 font-semibold text-sm`}>
                    {formatRate(exchange.exchangeRate)}
                  </td>
                  <td className={`${TD_NUM} py-4 text-purple-300 font-medium text-sm`}>
                    {isRealized ? "—" : formatRate(exchange.currentRate)}
                  </td>
                  <td className={`${TD_NUM} py-4 font-semibold text-white text-sm`}>
                    <Amount>{formatCurrency(currentValueDisplay, "EUR")}</Amount>
                  </td>
                  <td className={`${TD_NUM} py-4 text-sm`}>
                    {renderResult(percentageDisplay, differenceDisplay, isProfit)}
                  </td>
                  <td className={`${TD_NUM} py-4`}>{renderMenu(exchange)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
