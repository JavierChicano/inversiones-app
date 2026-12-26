'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRefresh } from '@/app/dashboard/layout';
import { useAuth } from '@/context/AuthContext';
import { useCache } from '@/context/CacheContext';
import Amount from '@/components/Amount';
import DeleteConfirmModal from '@/components/dashboard/DeleteConfirmModal';
import HeaderAction from '@/components/dashboard/HeaderAction';
import StakingMovementModal from '@/components/dashboard/StakingMovementModal';
import StakingTable from '@/components/dashboard/StakingTable';
import { assertApiOk } from '@/lib/hooks/formHelpers';
import { formatDate, formatNumber, formatPercent, formatQuantity, formatSignedCurrency, formatUsd } from '@/lib/utils/formatters';

const MOVEMENT_NAMES = { STAKE: 'el alta', UNSTAKE: 'la retirada', REWARD: 'la recompensa' };
const coins = (value) => formatQuantity(value, { maximumFractionDigits: 8 });

function Figure({ label, hint, tone = 'text-white', children }) {
  return (
    <div>
      <dt className="text-sm font-medium text-zinc-400">{label}</dt>
      <dd className={`mt-0.5 whitespace-nowrap text-lg font-bold tabular-nums ${tone}`}><Amount>{children}</Amount></dd>
      <dd className="mt-0.5 text-xs tabular-nums text-zinc-500">{hint}</dd>
    </div>
  );
}

const PERIODS = [
  { key: 'day', label: 'Al día' },
  { key: 'month', label: 'Al mes' },
  { key: 'year', label: 'Al año' },
];

/** Lo que hay en staking, lo que ha dado y lo que daría. Lo estimado lleva siempre «≈»: no es dinero recibido */
function StakingSummary({ summary, stakings }) {
  const { estimatedUsd, simulation } = summary;
  const open = stakings.filter((staking) => staking.isOpen);
  const owned = summary.ownedByTicker;
  const single = owned.length === 1 ? owned[0] : null;
  const freeUsd = summary.totalCryptoUsdValue - summary.totalStakedUsdValue;
  const pendingUsd = open.reduce((sum, staking) => sum + staking.estimatedReward * staking.currentPrice, 0);

  return (
    <section
      aria-label="Resumen de staking"
      className="grid gap-5 rounded-xl border border-zinc-800 bg-zinc-900/50 p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:items-center md:px-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_15rem]"
    >
      <div>
        <h3 className="text-sm font-medium text-zinc-400">En staking</h3>
        <Amount as="div" className="text-4xl font-bold tracking-tight tabular-nums text-white">{formatUsd(summary.totalStakedUsdValue)}</Amount>
        <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-zinc-700" aria-hidden="true">
          <div className="bg-[#338ced]" style={{ width: `${Math.min(100, summary.stakedPercentage)}%` }} />
        </div>
        <div className="mt-1.5 text-xs text-zinc-500">{formatPercent(summary.stakedPercentage)} de tu cripto</div>
      </div>

      <div className="space-y-4 border-t border-zinc-800 pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Figure label="Recompensas recibidas" hint="de todos tus stakings" tone="text-emerald-300">
            {formatSignedCurrency(summary.rewardsUsdValue, 'USD')}
          </Figure>
          <Figure label="Sin apuntar" hint="estimado desde la última">≈ {formatUsd(pendingUsd)}</Figure>
          <Figure label="Libre" hint={single ? <Amount>{coins(single.available)} {single.ticker}</Amount> : 'cripto sin staking'}>
            {formatUsd(Math.max(0, freeUsd))}
          </Figure>
        </dl>
        <div>
          <dl className="grid grid-cols-3 gap-4">
            {PERIODS.map(({ key, label }) => (
              <Figure key={key} label={label}>≈ {formatUsd(estimatedUsd[key])}</Figure>
            ))}
          </dl>
          <p className="text-xs text-zinc-500">
            {open.length === 1 ? `Lo que te daría si el APY sigue en ${formatPercent(open[0].apy)}` : 'Lo que te daría con el APY estimado de cada staking'}
          </p>
        </div>
      </div>

      <div className="border-t border-zinc-800 pt-4 md:col-span-2 xl:col-span-1 xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0">
        <h3 className="text-sm font-medium text-zinc-400">Simulación · todo al {formatNumber(simulation.apy)} %</h3>
        <dl className="mt-2 grid grid-cols-3 gap-x-4 gap-y-1.5 xl:grid-cols-1">
          {PERIODS.map(({ key, label }) => (
            <div key={key} className="xl:flex xl:items-baseline xl:justify-between">
              <dt className="text-sm text-zinc-500">{label}</dt>
              <dd className="whitespace-nowrap font-semibold tabular-nums text-zinc-300"><Amount>≈ {formatUsd(simulation[key])}</Amount></dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs tabular-nums text-zinc-500">
          Con los <Amount>{formatUsd(simulation.baseUsd)}</Amount> de tu cartera, acciones incluidas
        </p>
      </div>
    </section>
  );
}

export default function StakingHubPage() {
  const { token } = useAuth();
  const { refreshVersion } = useRefresh();
  const { getCachedData, setCachedData, invalidateAllDashboardData } = useCache();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null); // { type, staking?, movement? }
  const [toDelete, setToDelete] = useState(null);

  const fetchStakingData = useCallback(async (skipCache = false) => {
    if (!token) return;

    const cached = skipCache ? null : getCachedData('staking-hub');
    if (cached) {
      setData(cached);
      setError(null);
      setLoading(false);
      return;
    }

    try {
      const response = await fetch('/api/staking', { headers: { Authorization: `Bearer ${token}` } });
      await assertApiOk(response, 'No se pudo cargar el staking');
      const responseData = await response.json();
      setData(responseData);
      setError(null);
      setCachedData('staking-hub', responseData);
    } catch (fetchError) {
      console.error(fetchError);
      setError(fetchError.message || 'Error cargando datos de staking');
    } finally {
      setLoading(false);
    }
  }, [token, getCachedData, setCachedData]);

  useEffect(() => {
    fetchStakingData();
  }, [fetchStakingData, refreshVersion]);

  const send = async (path, method, body) => {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body && JSON.stringify(body),
    });
    await assertApiOk(response, 'No se pudo guardar el movimiento');
    // Las recompensas son también transacciones: cambian el dashboard y el perfil
    invalidateAllDashboardData();
    await fetchStakingData(true);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-12 text-center">
        <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-cyan-500"></div>
        <p className="text-zinc-400">Cargando staking...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-6">
        <h2 className="text-lg font-semibold text-red-300">No se pudo cargar el staking</h2>
        <p className="mt-2 text-sm text-red-200/80">{error}</p>
      </div>
    );
  }

  const { summary, stakings } = data;

  return (
    <div className="space-y-6">
      <HeaderAction label="Poner en staking" title="Poner en staking" onClick={() => setForm({ type: 'STAKE' })} />

      <StakingSummary summary={summary} stakings={stakings} />

      <StakingTable
        stakings={stakings}
        onReward={(staking) => setForm({ type: 'REWARD', staking })}
        onUnstake={(staking) => setForm({ type: 'UNSTAKE', staking })}
        onEdit={(staking, movement) => setForm({ type: movement.type, staking, movement })}
        onDelete={(staking, movement) => setToDelete({ staking, movement })}
      />

      {/* Los modales se montan al abrirse: cada apertura empieza con el formulario limpio */}
      {form && (
        <StakingMovementModal
          {...form}
          stakings={stakings}
          holdings={summary.ownedByTicker}
          onClose={() => setForm(null)}
          onSubmit={(payload) =>
            form.movement ? send(`/api/staking/${form.movement.id}`, 'PUT', payload) : send('/api/staking', 'POST', payload)
          }
        />
      )}

      {toDelete && (
        <DeleteConfirmModal onClose={() => setToDelete(null)} onDelete={() => send(`/api/staking/${toDelete.movement.id}`, 'DELETE')}>
          ¿Borrar {MOVEMENT_NAMES[toDelete.movement.type]} de {toDelete.staking.assetTicker} del {formatDate(toDelete.movement.date)}?
          {toDelete.movement.type === 'REWARD' && toDelete.movement.transactionId && ' También se borra de Transacciones.'}
        </DeleteConfirmModal>
      )}
    </div>
  );
}
