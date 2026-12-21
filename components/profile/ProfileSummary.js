'use client';

import { TrendingUpIcon, CashIcon, ChartIcon, LeverageIcon } from '@/components/icons';
import { formatCurrency, formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';
import Amount from '@/components/Amount';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';

const TONE = {
  green: 'bg-green-500/10 text-green-500 border-green-500/20',
  red: 'bg-red-500/10 text-red-500 border-red-500/20',
};

function SummaryTile({ title, value, currency, hint, icon }) {
  const tone = value >= 0 ? 'green' : 'red';

  return (
    <div className="flex items-center gap-3 bg-zinc-900/60 border border-zinc-800 rounded-lg p-3 hover:border-zinc-700 transition-colors">
      <div className={`shrink-0 p-2 rounded-lg border ${TONE[tone]}`}>{icon}</div>
      <div className="min-w-0">
        <div className="text-xs uppercase tracking-wide text-zinc-500">{title}</div>
        <div className={`text-lg font-bold leading-tight ${value >= 0 ? 'text-green-500' : 'text-red-500'}`}>
          <Amount>{formatSignedCurrency(value, currency)}</Amount>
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
 * tres primeros indicadores; el cuarto aísla la parte apalancada. Las cifras van en la moneda
 * principal (Perfil) y la otra moneda, como pista, en la primera tarjeta.
 */
export default function ProfileSummary({ stats, leverage, loading, error }) {
  const { currency, secondary, pick, pickSecondary } = useMainCurrency();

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
  const levRealized = pick(lev.realizedNetPnl);
  const levLatent = pick(lev.unrealizedNetPnl);
  const hasLeverage = (lev.openCount || 0) > 0 || (lev.closedCount || 0) > 0;

  const spotRealized = pick(stats.netTotal);
  const spotLatent = pick(stats.portfolioTotal) - pick(stats.invested);

  const realized = spotRealized + levRealized;
  const latent = spotLatent + levLatent;
  const total = realized + latent;
  // La otra moneda, como referencia en la primera tarjeta
  const totalSecondary =
    pickSecondary(stats.netTotal) + pickSecondary(lev.realizedNetPnl) +
    pickSecondary(stats.portfolioTotal) - pickSecondary(stats.invested) + pickSecondary(lev.unrealizedNetPnl);

  const invested = pick(stats.invested) + pick(lev.marginInvested);
  const latentPercent = invested > 0 ? (latent / invested) * 100 : 0;

  return (
    <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 ${hasLeverage ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
      <SummaryTile
        title="Resultado neto total"
        value={total}
        currency={currency}
        hint={`${formatSignedCurrency(totalSecondary, secondary)} · realizado + latente${hasLeverage ? ' · contado + CFD' : ''}`}
        icon={<TrendingUpIcon className="w-5 h-5" />}
      />
      <SummaryTile
        title="P&L realizado"
        value={realized}
        currency={currency}
        hint={
          hasLeverage
            ? `${stats.closedPositions || 0} ventas ${formatSignedCurrency(spotRealized, currency)} · ${lev.closedCount || 0} CFD ${formatSignedCurrency(levRealized, currency)}`
            : `${formatSignedCurrency(pickSecondary(stats.netTotal), secondary)} · ${stats.closedPositions || 0} ventas`
        }
        icon={<CashIcon className="w-5 h-5" />}
      />
      <SummaryTile
        title="P&L latente"
        value={latent}
        currency={currency}
        hint={`${formatSignedPercent(latentPercent)} sobre ${formatCurrency(invested, currency)} ${hasLeverage ? 'invertidos + garantía' : 'invertidos'}`}
        icon={<ChartIcon className="w-5 h-5" />}
      />
      {hasLeverage && (
        <SummaryTile
          title="P&L apalancado (CFD)"
          value={levRealized + levLatent}
          currency={currency}
          hint={`Realizado ${formatSignedCurrency(levRealized, currency)} · latente ${formatSignedCurrency(levLatent, currency)} · ${lev.openCount || 0} abiertas`}
          icon={<LeverageIcon className="w-5 h-5" />}
        />
      )}
    </div>
  );
}
