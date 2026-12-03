'use client';

import { useAuth } from '@/context/AuthContext';
import { useCache } from '@/context/CacheContext';
import { useCallback, useEffect, useState } from 'react';
import { useRefresh } from '@/app/dashboard/layout';
import DashboardGrid from '@/components/dashboard/DashboardGrid';
import QuickAddTransaction from '@/components/dashboard/QuickAddTransaction';
import { DEFAULT_PROGRESSION_RANGE, buildProgressionRequest } from '@/components/dashboard/progressionRange';
import { readApiError } from '@/lib/hooks/formHelpers';

const DASHBOARD_CACHE_KEY = 'dashboard-stats';

export default function DashboardPage() {
  const { token } = useAuth();
  const { getCachedData, setCachedData, invalidateAllDashboardData, PROGRESSION_CACHE_DURATION } = useCache();
  const { refreshVersion } = useRefresh();
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchDashboardData = useCallback(
    async ({ skipCache = false } = {}) => {
      if (!token) return;

      if (!skipCache) {
        const cached = getCachedData(DASHBOARD_CACHE_KEY);
        if (cached) {
          setDashboardData(cached);
          setError(null);
          setLoading(false);
          return;
        }
      }

      try {
        setLoading(true);
        setError(null);

        // Mismo rango y muestreo que pide el gráfico de progresión para su rango por defecto
        const progressionRequest = buildProgressionRequest(DEFAULT_PROGRESSION_RANGE);
        const params = new URLSearchParams(progressionRequest.params);
        params.delete('onlyProgression');

        const response = await fetch(`/api/dashboard/stats?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!response.ok) {
          throw new Error(await readApiError(response, 'No se pudieron cargar los datos del dashboard'));
        }

        const data = await response.json();
        setDashboardData(data);
        setCachedData(DASHBOARD_CACHE_KEY, data);
        // La serie queda también bajo la clave del gráfico: al montarse la reutiliza en lugar
        // de repetir la petición (antes cada carga del dashboard llamaba dos veces a la API).
        setCachedData(
          progressionRequest.cacheKey,
          { progression: data.progression, transactions: data.transactions, progressionMeta: data.progressionMeta },
          PROGRESSION_CACHE_DURATION
        );
      } catch (err) {
        console.error('Error cargando el dashboard:', err);
        setError(err.message || 'No se pudieron cargar los datos del dashboard');
      } finally {
        setLoading(false);
      }
    },
    [token, getCachedData, setCachedData, PROGRESSION_CACHE_DURATION]
  );

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData, refreshVersion]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-zinc-400">Cargando datos...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Un fallo de carga se muestra como tal (antes parecía una cartera vacía) */}
      {error && (
        <div className="mb-6 flex flex-col gap-3 rounded-xl border border-red-500/40 bg-red-500/10 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-red-300">No se pudo cargar el dashboard</h2>
            <p className="mt-1 text-sm text-red-200/80">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => fetchDashboardData({ skipCache: true })}
            className="btn-secondary rounded-lg"
          >
            Reintentar
          </button>
        </div>
      )}

      {dashboardData ? (
        <DashboardGrid data={dashboardData} />
      ) : error ? null : (
        <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-12 text-center">
          <div className="max-w-md mx-auto">
            <div className="text-6xl mb-4">📈</div>
            <h2 className="text-2xl font-bold text-white mb-2">No hay datos disponibles</h2>
            <p className="text-zinc-400 mb-6">
              Comienza agregando tu primera transacción para ver estadísticas de tu portfolio.
            </p>
            <p className="text-zinc-500 text-sm">
              Usa el botón flotante (+) en la esquina inferior derecha para agregar una transacción.
            </p>
          </div>
        </div>
      )}

      <QuickAddTransaction
        onTransactionAdded={() => {
          // La transacción nueva afecta también a Transacciones, Perfil, Staking y a los gráficos
          invalidateAllDashboardData();
          fetchDashboardData({ skipCache: true });
        }}
      />
    </>
  );
}
