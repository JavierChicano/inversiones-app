'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useRefresh } from '@/app/dashboard/layout';
import ClosedSummary from '@/components/dashboard/ClosedSummary';
import GainsCalendar from '@/components/dashboard/GainsCalendar';
import ClosedByAsset from '@/components/dashboard/ClosedByAsset';
import RealizedGainsChart from '@/components/dashboard/RealizedGainsChart';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import { flattenTrades, gainsAgainstLosses, gainsCalendar, groupByAsset } from '@/lib/utils/closedAnalysis';
import { toMonthKey } from '@/lib/utils/contributions';

export default function AnalyticsPage() {
  const { token } = useAuth();
  const { refreshVersion } = useRefresh();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [month, setMonth] = useState(null); // 'YYYY-MM' elegido en el calendario
  const { currency, fromUsd, fromEur } = useMainCurrency();

  useEffect(() => {
    const fetchAnalytics = async () => {
      if (!token) return;

      try {
        const response = await fetch('/api/analytics/closed-positions', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          throw new Error('Error al cargar análisis');
        }

        const result = await response.json();
        setData(result);
        setError(null);
      } catch (err) {
        console.error('Error fetching analytics:', err);
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchAnalytics();
  }, [token, refreshVersion]);

  if (loading) {
    return (
      <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-12 text-center">
        <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
        <p className="text-zinc-400 mt-4">Cargando análisis...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/50 rounded-xl p-6">
        <p className="text-red-400">⚠️ {error}</p>
      </div>
    );
  }

  if (!data || data.closedPositions.length === 0) {
    return (
      <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
        <h2 className="text-2xl font-bold text-white mb-4">Análisis de Posiciones Cerradas</h2>
        <p className="text-zinc-400 mb-6">
          Análisis detallado del rendimiento de tus operaciones realizadas.
        </p>
        
        <div className="bg-zinc-800/50 rounded-lg p-8 text-center">
          <div className="text-5xl mb-4">📊</div>
          <p className="text-zinc-400">
            No hay posiciones cerradas aún. Las ventas al contado y los cierres de posiciones apalancadas aparecerán aquí.
          </p>
        </div>
      </div>
    );
  }

  const { metrics, closedPositions, progression } = data;
  const { eurUsd } = data.exchangeRate;
  // La API da los cierres en EUR y las métricas en USD: todo se enseña en la moneda principal (Perfil)
  const main = { currency, fromUsd: (usd) => fromUsd(usd, eurUsd), fromEur: (eur) => fromEur(eur, eurUsd) };
  const trades = flattenTrades(closedPositions);
  const ofMonth = month ? trades.filter(({ date }) => toMonthKey(date) === month) : trades;
  // Al recargar, el mes elegido puede haberse quedado sin cierres
  const activeMonth = ofMonth.length > 0 ? month : null;

  return (
    <div className="space-y-6">
      {/* Sin cabecera propia: el título lo da la pestaña */}
      <ClosedSummary metrics={metrics} sides={gainsAgainstLosses(trades)} {...main} />

      <GainsCalendar years={gainsCalendar(trades)} selected={activeMonth} onSelect={setMonth} {...main} />

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <ClosedByAsset
          assets={groupByAsset(activeMonth ? ofMonth : trades)}
          month={activeMonth}
          onClearMonth={() => setMonth(null)}
          {...main}
        />
        <RealizedGainsChart data={progression} exchangeRate={eurUsd} />
      </div>
    </div>
  );
}
