'use client';

import { TrendingUpIcon, CashIcon, ChartIcon, LeverageIcon } from '@/components/icons';
import { formatCurrency, formatSignedCurrency } from '@/lib/utils/formatters';
import Amount from '@/components/Amount';

const TONE = {
  green: 'bg-green-500/10 text-green-500 border-green-500/20',
  red: 'bg-red-500/10 text-red-500 border-red-500/20',
};

function SummaryTile({ title, value, hint, icon }) {
  const tone = value >= 0 ? 'green' : 'red';

  return (
    <div className="flex items-center gap-3 bg-zinc-900/60 border border-zinc-800 rounded-lg p-3 hover:border-zinc-700 transition-colors">
      <div className={`shrink-0 p-2 rounded-lg border ${TONE[tone]}`}>{icon}</div>
      <div className="min-w-0">
        <div className="text-xs uppercase tracking-wide text-zinc-500">{title}</div>
        <div className={`text-lg font-bold leading-tight ${value >= 0 ? 'text-green-500' : 'text-red-500'}`}>
          <Amount>{formatSignedCurrency(value)}</Amount>
        </div>
        {/* Sin truncar: el desglose puede ocupar dos líneas en las tarjetas estrechas */}
        <div className="text-xs leading-4 text-zinc-500"><Amount>{hint}</Amount></div>
      </div>
    </div>
  );
}

function SkeletonTile() {
  return (
    <div className="flex items-center gap-3 bg-zinc-900/60 border border-zinc-800 rounded-lg p-3 animate-pulse">
      <div className="h-10 w-10 bg-zinc-800 rounded-lg" />
      <div className="flex-1 space-y-2">
        <div className="h-3 w-28 bg-zinc-800 rounded" />
        <div className="h-5 w-32 bg-zinc-800 rounded" />
        <div className="h-3 w-40 bg-zinc-800 rounded" />
      </div>
    </div>
  );
}

/**
 * Resumen general del perfil: resultado neto total, P&L realizado, P&L latente y P&L apalancado.
 * Recibe `stats` y `leverage` de /api/dashboard/stats. El contado y los CFD se suman en los
 * tres primeros indicadores; el cuarto aísla la parte apalancada.
 */
export default function ProfileSummary({ stats, leverage, loading, error }) {
  if (loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <SkeletonTile />
        <SkeletonTile />
        <SkeletonTile />
        <SkeletonTile />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg text-sm">
        {error}
      </div>
    );
  }

  if (!stats) {
    return (
      <p className="text-zinc-500 text-sm">
        Todavía no hay datos suficientes. Añade transacciones para ver tu resumen.
      </p>
    );
  }

  const lev = leverage || {};
  const levRealizedEur = lev.realizedNetPnl?.eur ?? 0;
  const levRealizedUsd = lev.realizedNetPnl?.usd ?? 0;
  const levLatentEur = lev.unrealizedNetPnl?.eur ?? 0;
  const levLatentUsd = lev.unrealizedNetPnl?.usd ?? 0;
  const levMarginEur = lev.marginInvested?.eur ?? 0;
  const hasLeverage = (lev.openCount || 0) > 0 || (lev.closedCount || 0) > 0;

  const spotRealizedEur = stats.netTotal?.eur ?? 0;
  const spotRealizedUsd = stats.netTotal?.usd ?? 0;
  const spotLatentEur = (stats.portfolioTotal?.eur ?? 0) - (stats.invested?.eur ?? 0);
  const spotLatentUsd = (stats.portfolioTotal?.usd ?? 0) - (stats.invested?.usd ?? 0);

  const realizedEur = spotRealizedEur + levRealizedEur;
  const realizedUsd = spotRealizedUsd + levRealizedUsd;
  const latentEur = spotLatentEur + levLatentEur;
  const latentUsd = spotLatentUsd + levLatentUsd;
  const totalEur = realizedEur + latentEur;
  const totalUsd = realizedUsd + latentUsd;

  const investedUsd = (stats.invested?.usd ?? 0) + (lev.marginInvested?.usd ?? 0);
  const latentPercent = investedUsd > 0 ? (latentUsd / investedUsd) * 100 : 0;
  const investedEur = (stats.invested?.eur ?? 0) + levMarginEur;

  return (
    <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 ${hasLeverage ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
      <SummaryTile
        title="Resultado neto total"
        value={totalEur}
        hint={`${formatSignedCurrency(totalUsd, 'USD')} · realizado + latente${hasLeverage ? ' · contado + CFD' : ''}`}
        icon={<TrendingUpIcon className="w-5 h-5" />}
      />
      <SummaryTile
        title="P&L realizado"
        value={realizedEur}
        hint={
          hasLeverage
            ? `${stats.closedPositions || 0} ventas ${formatSignedCurrency(spotRealizedEur)} · ${lev.closedCount || 0} CFD ${formatSignedCurrency(levRealizedEur)}`
            : `${formatSignedCurrency(realizedUsd, 'USD')} · ${stats.closedPositions || 0} ventas`
        }
        icon={<CashIcon className="w-5 h-5" />}
      />
      <SummaryTile
        title="P&L latente"
        value={latentEur}
        hint={`${latentPercent >= 0 ? '+' : ''}${latentPercent.toFixed(2)}% sobre ${formatCurrency(investedEur)} ${hasLeverage ? 'invertidos + garantía' : 'invertidos'}`}
        icon={<ChartIcon className="w-5 h-5" />}
      />
      {hasLeverage && (
        <SummaryTile
          title="P&L apalancado (CFD)"
          value={levRealizedEur + levLatentEur}
          hint={`Realizado ${formatSignedCurrency(levRealizedEur)} · latente ${formatSignedCurrency(levLatentEur)} · ${lev.openCount || 0} abiertas`}
          icon={<LeverageIcon className="w-5 h-5" />}
        />
      )}
    </div>
  );
}
