"use client";

import PortfolioSummary from "./PortfolioSummary";
import ProgressionChart from "./ProgressionChart";
import PositionsTable from "./PositionsTable";

export default function DashboardGrid({ data }) {
  if (!data) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-zinc-400">Cargando dashboard...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Resumen, resultado por posición y reparto, en una sola tarjeta */}
      <PortfolioSummary
        stats={data.stats}
        leverage={data.leverage}
        positions={data.stockDistribution}
        eurUsd={data.exchangeRate.eurUsd}
        progression={data.progression}
      />

      {/* Segunda fila: tabla de posiciones */}
      <PositionsTable data={data.stockDistribution} eurUsd={data.exchangeRate.eurUsd} />

      {/* Tercera fila: progresión, a todo el ancho */}
      <ProgressionChart
        data={data.progression}
        transactions={data.transactions}
        exchangeRate={data.exchangeRate.eurUsd}
      />
    </div>
  );
}
