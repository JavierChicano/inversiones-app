'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRefresh } from '@/app/dashboard/layout';
import { useAuth } from '@/context/AuthContext';
import { useCache } from '@/context/CacheContext';
import StatsCard from '@/components/dashboard/StatsCard';
import HeaderAction from '@/components/dashboard/HeaderAction';
import Amount from '@/components/Amount';
import AddStakingPositionModal from '@/components/dashboard/AddStakingPositionModal';
import StakingPositionsTable from '@/components/dashboard/StakingPositionsTable';
import StakingHistoryTable from '@/components/dashboard/StakingHistoryTable';
import UnstakeStakingModal from '@/components/dashboard/UnstakeStakingModal';
import {
  CoinStackIcon,
  LockIcon,
  PercentIcon,
} from '@/components/icons';
import { formatPercent, formatQuantity, formatUsd } from '@/lib/utils/formatters';

export default function StakingHubPage() {
  const { token } = useAuth();
  const { refreshVersion } = useRefresh();
  const { getCachedData, setCachedData, invalidateAllDashboardData } = useCache();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [data, setData] = useState({
    summary: {
      totalCryptoOwned: 0,
      totalStaked: 0,
      stakedPercentage: 0,
      totalCryptoUsdValue: 0,
      totalStakedUsdValue: 0,
      ownedByTicker: [],
      stakedByTicker: [],
    },
    positions: [],
    history: [],
    availableCryptos: [],
  });
  const [selectedPosition, setSelectedPosition] = useState(null);
  const [isUnstakeModalOpen, setIsUnstakeModalOpen] = useState(false);

  const fetchStakingData = useCallback(async (skipCache = false) => {
    if (!token) return;

    if (!skipCache) {
      const cached = getCachedData('staking-hub');
      if (cached) {
        setData(cached);
        setLoading(false);
        return;
      }
    }

    try {
      setLoading(true);
      setError(null);

      const response = await fetch('/api/staking', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error('No se pudo cargar Staking Hub');
      }

      const responseData = await response.json();
      setData(responseData);
      setCachedData('staking-hub', responseData);
    } catch (fetchError) {
      console.error(fetchError);
      setError(fetchError.message || 'Error cargando datos de staking');
    } finally {
      setLoading(false);
    }
  }, [token, getCachedData, setCachedData]);

  const handleCreatePosition = async (payload) => {
    const response = await fetch('/api/staking', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || 'No fue posible crear la posición');
    }

    // El staking toca dashboard, perfil y transacciones (recompensas): se vacía toda la caché
    invalidateAllDashboardData();
    await fetchStakingData(true);
  };

  const handleUnstake = (position) => {
    setSelectedPosition(position);
    setIsUnstakeModalOpen(true);
  };

  const handleUnstakeSubmit = async (payload) => {
    if (!selectedPosition) return;

    const response = await fetch(`/api/staking/${selectedPosition.id}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || 'No fue posible retirar el staking');
    }

    invalidateAllDashboardData();
    await fetchStakingData(true);
    setSelectedPosition(null);
  };

  useEffect(() => {
    fetchStakingData();
  }, [fetchStakingData, refreshVersion]);

  const totals = useMemo(() => {
    const annualUsd = (data.positions || []).reduce(
      (sum, position) => sum + (position.projection?.annual?.usd || 0),
      0
    );

    return {
      annualUsd,
    };
  }, [data.positions]);

  const ownedByTickerLabel = useMemo(() => {
    const items = data.summary.ownedByTicker || [];
    if (!items.length) return 'Sin posiciones de cripto';
    return items
      .slice(0, 4)
      .map((item) => `${item.ticker}: ${formatQuantity(item.quantity)}`)
      .join(' | ');
  }, [data.summary.ownedByTicker]);

  const stakedByTickerLabel = useMemo(() => {
    const items = data.summary.stakedByTicker || [];
    if (!items.length) return 'Sin staking activo';
    return items
      .slice(0, 4)
      .map((item) => `${item.ticker}: ${formatQuantity(item.amountStaked)}`)
      .join(' | ');
  }, [data.summary.stakedByTicker]);

  if (loading) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-12 text-center">
        <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-cyan-500"></div>
        <p className="text-zinc-400">Cargando Staking Hub...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-6">
        <h2 className="text-lg font-semibold text-red-300">Error cargando Staking Hub</h2>
        <p className="mt-2 text-sm text-red-200/80">{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Sin cabecera propia: el título lo da la pestaña y la acción principal va en la cabecera del panel */}
      <HeaderAction label="Nueva posición" title="Nueva posición en staking" onClick={() => setIsModalOpen(true)} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <StatsCard
          title="Cripto en posesión"
          value={formatUsd(data.summary.totalCryptoUsdValue)}
          subValue={ownedByTickerLabel}
          sensitive
          icon={<CoinStackIcon className="h-5 w-5" />}
          color="blue"
        />
        <StatsCard
          title="Actualmente en staking"
          value={formatUsd(data.summary.totalStakedUsdValue)}
          subValue={stakedByTickerLabel}
          sensitive
          icon={<LockIcon className="h-5 w-5" />}
          color="indigo"
        />
        <StatsCard
          title="% de cripto en staking"
          value={formatPercent(data.summary.stakedPercentage)}
          subValue={
            <>
              Proyección anual: <Amount>{formatUsd(totals.annualUsd)}</Amount>
            </>
          }
          icon={<PercentIcon className="h-5 w-5" />}
          color="green"
        />
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">Posiciones activas</h3>
          <span className="text-xs uppercase tracking-wide text-zinc-500">
            {(data.positions || []).length} posiciones
          </span>
        </div>
        <StakingPositionsTable positions={data.positions} onUnstake={handleUnstake} />
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">Historial de staking</h3>
          <span className="text-xs uppercase tracking-wide text-zinc-500">
            {(data.history || []).length} eventos
          </span>
        </div>
        <StakingHistoryTable history={data.history} />
      </section>

      {/* Los modales se montan al abrirse: cada apertura empieza con el formulario limpio */}
      {isModalOpen && (
        <AddStakingPositionModal
          isOpen
          onClose={() => setIsModalOpen(false)}
          onSubmit={handleCreatePosition}
          assets={data.availableCryptos || []}
          holdings={data.summary.ownedByTicker || []}
        />
      )}

      {isUnstakeModalOpen && selectedPosition && (
        <UnstakeStakingModal
          key={selectedPosition.id}
          isOpen
          onClose={() => setIsUnstakeModalOpen(false)}
          onSubmit={handleUnstakeSubmit}
          position={selectedPosition}
        />
      )}
    </div>
  );
}
