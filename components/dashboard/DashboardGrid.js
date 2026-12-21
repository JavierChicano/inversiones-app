"use client";

import StatsCard from "./StatsCard";
import Amount from "../Amount";
import StockDistributionChart from "./StockDistributionChart";
import WinRateChart from "./WinRateChart";
import ProgressionChart from "./ProgressionChart";
import PositionsTable from "./PositionsTable";
import {
  TrendingUpIcon,
  CashIcon,
  PercentIcon,
  BarChartIcon,
  CreditCardIcon,
  DollarIcon,
} from "../icons";
import { formatCurrency, formatRate, formatSignedCurrency, formatSignedPercent as formatPercent } from '@/lib/utils/formatters';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';

export default function DashboardGrid({ data }) {
  // Moneda principal (Perfil): la de las tarjetas; la otra va atenuada debajo
  const { currency, secondary, pick, pickSecondary } = useMainCurrency();

  if (!data) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-zinc-400">Cargando dashboard...</div>
      </div>
    );
  }

  // Calcular la ganancia/pérdida absoluta basada en el ROI
  const roiAmount = pick(data.stats.portfolioTotal) - pick(data.stats.invested);

  // Neto realizado: ventas al contado + cierres de CFD (mismo total que "Ganancia Total
  // Realizada" en Análisis)
  const spotNet = pick(data.stats.netTotal);
  const cfdNet = pick(data.leverage?.realizedNetPnl);
  const cfdClosedCount = data.leverage?.closedCount ?? 0;
  const spotClosedCount = data.stats.closedPositions || 0;
  const netTotal = spotNet + cfdNet;

  return (
    <div className="space-y-6">
      {/* Grid principal con 6 columnas */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-x-4 gap-y-4 lg:gap-y-4 lg:auto-rows-fr">
        {/* Primera fila: Portfolio (2 cols), Invertido (1 col), Stock Chart (3 cols x 2 rows) */}
        <div className="lg:col-span-2">
          <StatsCard
            title="Portfolio"
            value={formatCurrency(pick(data.stats.portfolioTotal), currency)}
            subValue={formatCurrency(pickSecondary(data.stats.portfolioTotal), secondary)}
            sensitive
            color="blue"
            icon={<CreditCardIcon className="w-6 h-6" />}
            large
          />
        </div>
        <div>
          <StatsCard
            title="Invertido"
            value={formatCurrency(pick(data.stats.invested), currency)}
            subValue={formatCurrency(pickSecondary(data.stats.invested), secondary)}
            sensitive
            color="blue"
            icon={<CashIcon className="w-6 h-6" />}
          />
        </div>
        {/* Stock Distribution Chart - ocupa 3 columnas y 2 filas */}
        <div className="col-span-2 lg:col-span-3 lg:row-span-2">
          <StockDistributionChart
            data={data.stockDistribution}
            exchangeRate={data.exchangeRate.eurUsd}
          />
        </div>

        {/* Segunda fila: Neto Total, ROI, Ganancia Media (1 columna cada una). En móvil el neto
            ocupa el ancho entero (su desglose no cabe en media columna) y ROI y Ganancia Media
            quedan emparejadas debajo. */}
        <StatsCard
          className="col-span-2 lg:col-span-1"
          title="Neto Total"
          value={
            <span className={netTotal >= 0 ? "text-green-500" : "text-red-500"}>
              <Amount>{formatSignedCurrency(netTotal, currency)}</Amount>
            </span>
          }
          subValue={
            cfdClosedCount > 0 ? (
              <div className="space-y-1">
                <NetSegment tone="spot" label="Contado" value={spotNet} currency={currency} />
                <NetSegment tone="cfd" label="CFD" value={cfdNet} currency={currency} />
                <div className="pt-0.5 text-xs">
                  Cerradas: {spotClosedCount} ventas · {cfdClosedCount} CFD
                </div>
              </div>
            ) : (
              `Posiciones cerradas: ${spotClosedCount}`
            )
          }
          color={netTotal >= 0 ? "green" : "red"}
          icon={<TrendingUpIcon className="w-6 h-6" />}
        />

        <StatsCard
          title="ROI"
          value={
            <span
              className={
                data.stats.roi >= 0 ? "text-green-500" : "text-red-500"
              }
            >
              {formatPercent(data.stats.roi)}
            </span>
          }
          subValue={
            <>
              {roiAmount >= 0 ? "Ganancia" : "Pérdida"}:{" "}
              <Amount>{formatCurrency(Math.abs(roiAmount), currency)}</Amount>
            </>
          }
          color={data.stats.roi >= 0 ? "green" : "red"}
          icon={<BarChartIcon className="w-6 h-6" />}
        />

        <StatsCard
          title="Ganancia Media"
          value={
            <span
              className={
                data.stats.avgGain >= 0 ? "text-purple-500" : "text-orange-500"
              }
            >
              {formatPercent(data.stats.avgGain)}
            </span>
          }
          subValue={`Posiciones ganadoras: ${Math.round(
            (data.stats.winRate / 100) * data.stockDistribution.length
          )}/${data.stockDistribution.length}`}
          color={data.stats.avgGain >= 0 ? "purple" : "orange"}
          icon={<PercentIcon className="w-6 h-6" />}
        />
      </div>

      {/* Tercera fila tabla de posiciones */}
      <PositionsTable data={data.stockDistribution} eurUsd={data.exchangeRate.eurUsd} />

      {/* Cuarta fila: Gráfico de progresión, Win Rate, Cambio EUR/USD */}
      <div className="grid grid-cols-1 lg:grid-cols-6 gap-4">
        {/* Progression Chart - 4 columnas (2/3) */}
        <div className="lg:col-span-4 h-full">
          <ProgressionChart 
            data={data.progression} 
            transactions={data.transactions} 
            progressionMeta={data.progressionMeta}
            exchangeRate={data.exchangeRate.eurUsd}
          />
        </div>

        <div className="grid lg:col-span-2 gap-4">
          <WinRateChart
            winRate={data.stats.winRate}
            positions={data.stockDistribution}
          />
          <div className="grid gap-4 grid-cols-2">
            <StatsCard
              title="Cambio Eur/Dólar"
              value={formatRate(data.exchangeRate.eurUsd)}
              subValue={`1 EUR = ${formatRate(data.exchangeRate.eurUsd)} USD`}
              color="indigo"
              icon={<DollarIcon className="w-6 h-6" />}
            />

            <StatsCard
              title="Cambio Dólar/Eur"
              value={formatRate(1 / data.exchangeRate.eurUsd)}
              subValue={`1 USD = ${formatRate(1 / data.exchangeRate.eurUsd)} EUR`}
              color="indigo"
              icon={<DollarIcon className="w-6 h-6" />}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Mismos colores que el desglose contado / CFD de Análisis (SplitStatsCard) */
const SEGMENT_DOTS = { spot: "bg-sky-400", cfd: "bg-fuchsia-400" };

/** Una línea del desglose del neto: tipo de operativa a la izquierda, importe a la derecha */
function NetSegment({ tone, label, value, currency }) {
  return (
    <div className="flex items-center justify-between gap-x-3 text-xs">
      <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
        <span className={`h-1.5 w-1.5 rounded-full ${SEGMENT_DOTS[tone]}`} />
        {label}
      </span>
      <span className={`font-semibold tabular-nums ${value >= 0 ? "text-green-500" : "text-red-500"}`}>
        <Amount>{formatSignedCurrency(value, currency)}</Amount>
      </span>
    </div>
  );
}
