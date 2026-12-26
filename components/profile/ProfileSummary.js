'use client';

import Amount from '@/components/Amount';
import SummaryRow from '@/components/dashboard/SummaryRow';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import { formatCurrency, formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';

const toneOf = (value) => (value >= 0 ? 'text-green-400' : 'text-red-400');

/** Lo puesto y lo que vale hoy, en la misma escala: se ve la diferencia sin leer las cifras */
function MoneyBar({ label, value, max, currency, color }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="text-zinc-400">{label}</span>
        <strong className="tabular-nums text-white"><Amount>{formatCurrency(value, currency)}</Amount></strong>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-800">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${max > 0 ? Math.max(0, (value / max) * 100) : 0}%` }} />
      </div>
    </div>
  );
}

/**
 * Resumen general del perfil: el beneficio real sobre el dinero puesto y de dónde sale (ventas, lo
 * que sigue abierto, CFD y cambio de divisa). Recibe `stats` y `leverage` de /api/dashboard/stats.
 * Las cifras van en la moneda principal (Perfil).
 */
export default function ProfileSummary({ stats, leverage, loading, error }) {
  const { currency, secondary, pick, pickSecondary } = useMainCurrency();

  if (loading) return <div className="h-64 animate-pulse rounded-lg bg-zinc-900/60 md:h-56" />;

  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg text-sm">
        {error}
      </div>
    );
  }

  if (!stats?.real) {
    return (
      <p className="text-zinc-500 text-sm">
        Todavía no hay datos suficientes. Añade transacciones para ver tu resumen.
      </p>
    );
  }

  const { real } = stats;
  const profit = pick(real.profit);
  const contributed = pick(real.contributed);
  const capital = pick(real.capital);
  const current = pick(real.current);
  const byCurrency = pick(real.currency);
  // Con dinero ya retirado, el ROI se mide sobre lo máximo que llegó a haber puesto
  const hasWithdrawn = capital - contributed > 0.01;

  const spotRealized = pick(stats.netTotal);
  const spotLatent = pick(stats.portfolioTotal) - pick(stats.invested);
  const cfd = pick(leverage?.realizedNetPnl) + pick(leverage?.unrealizedNetPnl);
  const cfdCount = (leverage?.openCount || 0) + (leverage?.closedCount || 0);
  const sales = stats.closedPositions || 0;
  const max = Math.max(contributed, current);

  return (
    <div className="grid gap-6 md:grid-cols-2 md:gap-10">
      <div>
        <h4 className="text-sm font-medium text-zinc-400">Beneficio real</h4>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
          <span className={`whitespace-nowrap text-4xl font-bold tracking-tight tabular-nums ${toneOf(profit)}`}>
            <Amount>{formatSignedCurrency(profit, currency)}</Amount>
          </span>
          {real.roi !== null && (
            <span className={`whitespace-nowrap text-xl font-semibold tabular-nums ${toneOf(profit)}`}>{formatSignedPercent(real.roi)}</span>
          )}
        </div>
        <p className="mt-1 text-sm tabular-nums text-zinc-500">
          <Amount>{formatSignedCurrency(pickSecondary(real.profit), secondary)}</Amount>
          {hasWithdrawn && (
            <> · ROI sobre los <Amount>{formatCurrency(capital, currency)}</Amount> que llegaste a tener puestos</>
          )}
        </p>
        {Number.isFinite(real.annualRoi) && (
          <p className="mt-3 text-sm text-zinc-400">
            <strong className={`text-base font-semibold tabular-nums ${toneOf(real.annualRoi)}`}>{formatSignedPercent(real.annualRoi)}</strong> al año
            <span className="text-zinc-500"> · cada euro cuenta desde el día en que lo pusiste</span>
          </p>
        )}
        <div className="mt-5 space-y-3">
          <MoneyBar label="Dinero que has puesto" value={contributed} max={max} currency={currency} color="bg-zinc-500" />
          <MoneyBar label="Lo que vale hoy" value={current} max={max} currency={currency} color="bg-[#338ced]" />
        </div>
      </div>

      <dl className="divide-y divide-zinc-800 self-center">
        <SummaryRow label="Ventas" hint={`${sales} ${sales === 1 ? 'hecha' : 'hechas'}`} tone={toneOf(spotRealized)}>
          <Amount>{formatSignedCurrency(spotRealized, currency)}</Amount>
        </SummaryRow>
        <SummaryRow label="Lo que tienes abierto" hint="sin vender" tone={toneOf(spotLatent)}>
          <Amount>{formatSignedCurrency(spotLatent, currency)}</Amount>
        </SummaryRow>
        {cfdCount > 0 && (
          <SummaryRow label="CFD" hint={`${cfdCount} ${cfdCount === 1 ? 'operación' : 'operaciones'}`} tone={toneOf(cfd)}>
            <Amount>{formatSignedCurrency(cfd, currency)}</Amount>
          </SummaryRow>
        )}
        <SummaryRow label="Cambio de divisa" hint="euro y dólar" tone={toneOf(byCurrency)}>
          <Amount>{formatSignedCurrency(byCurrency, currency)}</Amount>
        </SummaryRow>
        <SummaryRow label="Beneficio real" tone={toneOf(profit)} total>
          <Amount>{formatSignedCurrency(profit, currency)}</Amount>
        </SummaryRow>
      </dl>
    </div>
  );
}
