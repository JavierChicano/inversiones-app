"use client";

import { useState } from "react";
import Amount from "../Amount";
import RowMenu from "./RowMenu";
import TablePagination from "./TablePagination";
import { formatCurrency, formatDate, formatRate, formatSignedCurrency, formatSignedPercent } from "@/lib/utils/formatters";

const PAGE_SIZE = 10;
const DATE = { day: "numeric", month: "short", year: "numeric" };

const toneOf = (value) => (value >= 0 ? "text-green-400" : "text-red-400");
const sumBy = (items, pick) => items.reduce((sum, item) => sum + pick(item), 0);
const received = (exchange) => exchange.amount * exchange.exchangeRate;
/** Siempre en dólares por euro: en una vuelta a euros se guarda al revés */
const usdPerEur = ({ fromCurrency, exchangeRate }) =>
  fromCurrency === "EUR" || !(exchangeRate > 0) ? exchangeRate : 1 / exchangeRate;

/** Un cambio: lo que diste y lo que recibiste y, a la derecha, su resultado */
function ExchangeRow({ exchange, metrics, onEdit, onDelete }) {
  const isReturn = exchange.fromCurrency === "USD";
  const isPartial = metrics.mode === "open" && received(exchange) - metrics.remainingUsd > 0.01;

  return (
    <li data-exchange className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-zinc-800/30">
      <div className="min-w-0 flex-1 tabular-nums">
        <div className="flex flex-wrap gap-x-1.5 text-sm font-semibold text-white">
          <span className="whitespace-nowrap"><Amount>{formatCurrency(exchange.amount, exchange.fromCurrency)}</Amount></span>
          <span className="whitespace-nowrap">
            <span className="font-normal text-zinc-500">→</span>{" "}
            <Amount>{formatCurrency(received(exchange), exchange.toCurrency)}</Amount>
          </span>
        </div>
        <div className="mt-0.5 text-xs text-zinc-500">
          {formatDate(exchange.date, DATE)} · a {formatRate(usdPerEur(exchange))}
          {isPartial && <> · quedan <Amount>{formatCurrency(metrics.remainingUsd, "USD")}</Amount></>}
          {isReturn && <> · te costaron <Amount>{formatCurrency(metrics.basisEur, "EUR")}</Amount></>}
        </div>
      </div>
      <div className="shrink-0 whitespace-nowrap text-right tabular-nums">
        {metrics.mode === "returned" ? (
          <span className="text-sm text-zinc-500">Devuelto</span>
        ) : (
          <>
            <div className={`text-sm font-semibold ${toneOf(metrics.differenceEur)}`}>
              <Amount>{formatSignedCurrency(metrics.differenceEur, "EUR")}</Amount>
            </div>
            <div className="mt-0.5 text-xs text-zinc-500">{formatSignedPercent(metrics.percentage)}</div>
          </>
        )}
      </div>
      <RowMenu label="Acciones del cambio" actions={{ edit: () => onEdit(exchange), delete: () => onDelete(exchange) }} />
    </li>
  );
}

/** Los cambios en un sentido, con su resultado en la cabecera */
function ExchangeList({ title, hint, result, exchanges, empty, renderRow, children }) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(exchanges.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * PAGE_SIZE;

  return (
    <section aria-label={title} className="rounded-xl border border-zinc-800 bg-zinc-900/50">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3.5">
        <div>
          <h3 className="font-semibold text-white">{title}</h3>
          <p className="mt-0.5 text-xs tabular-nums text-zinc-500">{hint}</p>
        </div>
        {exchanges.length > 0 && (
          <span className={`whitespace-nowrap font-semibold tabular-nums ${toneOf(result)}`}>
            <Amount>{formatSignedCurrency(result, "EUR")}</Amount>
          </span>
        )}
      </div>

      {exchanges.length > 0 ? (
        <ul className="divide-y divide-zinc-800/60">{exchanges.slice(start, start + PAGE_SIZE).map(renderRow)}</ul>
      ) : (
        <p className="px-4 py-8 text-center text-sm text-zinc-500">{empty}</p>
      )}

      {totalPages > 1 && (
        <div className="px-4 pb-4 [&>div]:mt-0">
          <TablePagination
            page={safePage}
            totalPages={totalPages}
            start={start}
            pageSize={PAGE_SIZE}
            total={exchanges.length}
            noun="cambios"
            onChange={setPage}
          />
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * Cambios de divisa en dos listas, una por sentido. En «EUR a USD» salen los envíos con dólares que
 * siguen fuera; los que ya volvieron a euros van plegados al final, porque su resultado está en su
 * vuelta. Así las dos listas suman el «Resultado por divisa» de `CurrencySummary`.
 *
 * @param {{ exchanges: Array<object>, exchangeMetrics: ReturnType<typeof import('@/lib/utils/currencyExchangeMetrics').calculateCurrencyExchangeMetrics>,
 *   onDelete: (exchange: object) => void, onEdit: (exchange: object) => void }} props - `exchanges`:
 *   del más reciente al más antiguo
 */
export default function CurrencyExchangesTable({ exchanges, exchangeMetrics, onDelete, onEdit }) {
  const metricsOf = (exchange) => exchangeMetrics.byId.get(exchange.id);
  const sent = exchanges.filter((exchange) => exchange.fromCurrency === "EUR");
  const open = sent.filter((exchange) => metricsOf(exchange).mode === "open");
  const returned = sent.filter((exchange) => metricsOf(exchange).mode === "returned");
  const returns = exchanges.filter((exchange) => exchange.fromCurrency === "USD");
  const { openCostEur, openUnrealizedEur, recoveredEur, realizedNetEur } = exchangeMetrics.summary;

  const renderRow = (exchange) => (
    <ExchangeRow key={exchange.id} exchange={exchange} metrics={metricsOf(exchange)} onEdit={onEdit} onDelete={onDelete} />
  );

  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <ExchangeList
        title="EUR a USD"
        hint={<>{open.length} {open.length === 1 ? "envío" : "envíos"} · <Amount>{formatCurrency(openCostEur, "EUR")}</Amount></>}
        result={openUnrealizedEur}
        exchanges={open}
        empty={returned.length > 0 ? "Todo lo que enviaste ya ha vuelto a euros" : "No hay cambios de euros a dólares"}
        renderRow={renderRow}
      >
        {returned.length > 0 && (
          <details className="group border-t border-zinc-800">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-zinc-800/30">
              {returned.length} {returned.length === 1 ? "envío ya devuelto" : "envíos ya devueltos"}{" "}
              <span className="font-normal tabular-nums text-zinc-500">
                · <Amount>{formatCurrency(sumBy(returned, ({ amount }) => amount), "EUR")}</Amount>
              </span>
            </summary>
            <ul className="divide-y divide-zinc-800/60 border-t border-zinc-800">{returned.map(renderRow)}</ul>
          </details>
        )}
      </ExchangeList>

      <ExchangeList
        title="USD a EUR"
        hint={<>{returns.length} {returns.length === 1 ? "vuelta" : "vueltas"} · <Amount>{formatCurrency(recoveredEur, "EUR")}</Amount></>}
        result={realizedNetEur}
        exchanges={returns}
        empty="No hay cambios de dólares a euros"
        renderRow={renderRow}
      />
    </div>
  );
}
