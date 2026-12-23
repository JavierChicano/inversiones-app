"use client";

import Amount from "../Amount";
import { Fragment, useState } from "react";
import { calculateCurrencyExchangeMetrics, summarizeExchanges } from "@/lib/utils/currencyExchangeMetrics";
import { paginateExchangeYears } from "@/lib/utils/exchangeYears";
import RowMenu from "./RowMenu";
import TablePagination from "./TablePagination";
import { formatCurrency, formatRate, formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';
import { BODY_ROW, CARD_ITEM, CARD_LIST, HEAD_ROW, TD_NUM, TD_TEXT, TH_NUM, TH_TEXT } from "./tableStyles";

const PAGE_SIZE = 15;
const COLUMNS = 6;

/**
 * Cambios de divisa agrupados por año, con el más reciente desplegado, y paginados. El tipo actual
 * sale una sola vez, en la cabecera de la tabla; los totales de lo abierto, en `CurrencySummary`.
 */
export default function CurrencyExchangesTable({ exchanges, exchangeMetrics, onDelete, onEdit }) {
  const [page, setPage] = useState(1);
  // Años que el usuario ha plegado o desplegado a mano; el resto, según si es el más reciente
  const [toggledYears, setToggledYears] = useState({});
  const fallbackCurrentRate = exchanges.find((exchange) => exchange.currentRate)?.currentRate || 0;
  const computedMetrics = exchangeMetrics || calculateCurrencyExchangeMetrics(exchanges, fallbackCurrentRate);

  const formatDate = (date) => {
    return new Date(date).toLocaleDateString("es-ES", {
      day: "numeric",
      month: "short",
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

  const currentRate = exchanges.find((exchange) => exchange.fromCurrency === "EUR")?.currentRate || 0;
  const { groups, page: safePage, totalPages, totalRows, start } = paginateExchangeYears(exchanges, {
    isOpen: (year, index) => toggledYears[year] ?? index === 0,
    page,
    pageSize: PAGE_SIZE,
  });

  /** Resultado de una fila, compartido por la tabla y la tarjeta de móvil */
  const resultOf = (exchange) => {
    const metrics = computedMetrics.byId.get(exchange.id);
    return {
      difference: metrics?.differenceEur ?? exchange.difference,
      percentage: metrics?.percentage ?? exchange.percentage,
    };
  };

  /** Sentido del cambio; una vuelta a euros ya está realizada */
  const renderPair = (exchange) => (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <span className="whitespace-nowrap font-semibold text-white">
        {exchange.fromCurrency} <span className="font-normal text-zinc-500">→</span> {exchange.toCurrency}
      </span>
      {exchange.fromCurrency === "USD" && <span className="text-xs text-zinc-500">vuelta a euros</span>}
    </div>
  );

  /** En una vuelta a euros el tipo se guarda en euros por dólar: se añade en dólares por euro */
  const equivalentRate = (exchange) =>
    exchange.fromCurrency === "USD" && exchange.exchangeRate > 0
      ? `1 EUR = ${formatRate(1 / exchange.exchangeRate)}`
      : null;

  /** Cabecera de un año, que lo pliega y lo despliega */
  const renderYear = ({ year, open, exchanges: ofYear }) => {
    const { eurToUsd, usdToEur } = summarizeExchanges(ofYear);
    return (
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setToggledYears((prev) => ({ ...prev, [year]: !open }))}
        className="flex w-full cursor-pointer flex-wrap items-baseline gap-x-2 text-left text-sm tabular-nums text-zinc-400 transition-colors hover:text-white"
      >
        <span aria-hidden="true" className="w-3 text-zinc-500">{open ? "▾" : "▸"}</span>
        <span className="font-semibold text-white">{year}</span>
        <span>
          · {ofYear.length} {ofYear.length === 1 ? "cambio" : "cambios"}
        </span>
        {eurToUsd.count > 0 && (
          <span>
            · <Amount>{formatCurrency(eurToUsd.totalAmountEur, "EUR")}</Amount> enviados
          </span>
        )}
        {usdToEur.count > 0 && (
          <span>
            · <Amount>{formatCurrency(usdToEur.totalAmountEur, "EUR")}</Amount> recuperados
          </span>
        )}
      </button>
    );
  };

  /** Resultado: porcentaje y, debajo, el importe */
  const renderResult = (exchange) => {
    const { difference, percentage } = resultOf(exchange);
    const isProfit = difference >= 0;
    return (
      <div className="flex flex-col items-end gap-0.5 tabular-nums">
        <span className={`font-semibold ${isProfit ? "text-green-400" : "text-red-400"}`}>
          {formatSignedPercent(percentage)}
        </span>
        <span className={`text-xs ${isProfit ? "text-green-300" : "text-red-300"}`}>
          <Amount>{formatSignedCurrency(difference, "EUR")}</Amount>
        </span>
      </div>
    );
  };

  /** Menú de acciones de una fila; lo comparten la tabla y las tarjetas de móvil */
  const renderMenu = (exchange) => (
    <RowMenu
      label="Acciones del cambio"
      actions={{ edit: () => onEdit(exchange), delete: () => onDelete(exchange) }}
    />
  );

  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-white text-lg font-semibold">Cambios de Divisa</h3>
        {currentRate > 0 && (
          <span className="text-sm tabular-nums text-zinc-400">
            Tipo actual <span className="font-semibold text-white">{formatRate(currentRate)}</span>
          </span>
        )}
      </div>

      {/* Móvil: una tarjeta por cambio */}
      <ul className={CARD_LIST}>
        {groups.map((group) => (
          <Fragment key={group.year}>
            <li data-year className={CARD_ITEM}>{renderYear(group)}</li>
            {group.rows.map((exchange) => (
              <li key={exchange.id} data-exchange className={`${CARD_ITEM} flex items-start justify-between gap-2`}>
                <div className="min-w-0">
                  {renderPair(exchange)}
                  <div className="mt-1 text-xs tabular-nums text-zinc-400">
                    {formatDate(exchange.date)} · <Amount>{formatCurrency(exchange.amount, exchange.fromCurrency)}</Amount>
                  </div>
                  <div className="mt-0.5 text-xs tabular-nums text-zinc-500">
                    Tu tipo {formatRate(exchange.exchangeRate)}
                    {equivalentRate(exchange) && ` (${equivalentRate(exchange)})`}
                  </div>
                </div>
                <div className="flex shrink-0 items-start gap-1">
                  {renderResult(exchange)}
                  {renderMenu(exchange)}
                </div>
              </li>
            ))}
          </Fragment>
        ))}
      </ul>

      <div className="relative hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH_TEXT}>Fecha</th>
              <th className={TH_TEXT}>Sentido</th>
              <th className={TH_NUM}>Importe</th>
              <th className={TH_NUM}>Tu tipo</th>
              <th className={TH_NUM}>Resultado</th>
              <th className={TH_NUM}><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.year}>
                <tr data-year className="border-b border-zinc-800 bg-zinc-800/30">
                  <td colSpan={COLUMNS} className={`${TD_TEXT} py-2.5`}>{renderYear(group)}</td>
                </tr>
                {group.rows.map((exchange) => (
                  <tr key={exchange.id} data-exchange className={BODY_ROW}>
                    <td className={`${TD_TEXT} py-3 text-zinc-300 text-sm whitespace-nowrap`}>{formatDate(exchange.date)}</td>
                    <td className={`${TD_TEXT} py-3 text-sm`}>{renderPair(exchange)}</td>
                    <td className={`${TD_NUM} py-3 text-white font-medium text-sm`}>
                      <Amount>{formatCurrency(exchange.amount, exchange.fromCurrency)}</Amount>
                    </td>
                    <td className={`${TD_NUM} py-3 text-zinc-300 text-sm`}>
                      {formatRate(exchange.exchangeRate)}
                      {equivalentRate(exchange) && <div className="text-xs text-zinc-500">{equivalentRate(exchange)}</div>}
                    </td>
                    <td className={`${TD_NUM} py-3 text-sm`}>{renderResult(exchange)}</td>
                    <td className={`${TD_NUM} py-3`}>{renderMenu(exchange)}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      <TablePagination
        page={safePage}
        totalPages={totalPages}
        start={start}
        pageSize={PAGE_SIZE}
        total={totalRows}
        noun="cambios"
        onChange={setPage}
      />
    </div>
  );
}
