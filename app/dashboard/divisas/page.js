"use client";
import { useCallback, useEffect, useState } from "react";
import { useRefresh } from '@/app/dashboard/layout';
import { useAuth } from "@/context/AuthContext";
import { useCache } from "@/context/CacheContext";
import CurrencyExchangesTable from "@/components/dashboard/CurrencyExchangesTable";
import QuickAddCurrencyExchange from "@/components/dashboard/QuickAddCurrencyExchange";
import EditCurrencyExchangeModal from "@/components/dashboard/EditCurrencyExchangeModal";
import DeleteConfirmModal from "@/components/dashboard/DeleteConfirmModal";
import CurrencySummary from "@/components/dashboard/CurrencySummary";
import { calculateCurrencyExchangeMetrics } from "@/lib/utils/currencyExchangeMetrics";
import { readApiError } from "@/lib/hooks/formHelpers";
import { formatDate } from "@/lib/utils/formatters";

export default function DivisasPage() {
  const { token } = useAuth();
  const { refreshVersion } = useRefresh();
  const { getCachedData, setCachedData, invalidateAllDashboardData } = useCache();
  const [exchanges, setExchanges] = useState([]);
  const [summary, setSummary] = useState(null);
  const [currentRates, setCurrentRates] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editModalData, setEditModalData] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const fetchExchanges = useCallback(async (skipCache = false) => {
    if (!token) return;

    if (!skipCache) {
      const cached = getCachedData("currency-exchanges");
      if (cached) {
        setExchanges(cached.exchanges || []);
        setSummary(cached.summary || null);
        setCurrentRates(cached.currentRate || null);
        setError(null);
        setLoading(false);
        return;
      }
    }

    try {
      const response = await fetch("/api/currency-exchanges", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error("Error al cargar cambios de divisa");
      }

      const data = await response.json();
      setExchanges(data.exchanges || []);
      setSummary(data.summary || null);
      setCurrentRates(data.currentRate || null);
      setError(null);
      setCachedData("currency-exchanges", data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token, getCachedData, setCachedData]);

  useEffect(() => {
    fetchExchanges();
  }, [fetchExchanges, refreshVersion]);

  // Los cambios de divisa alimentan también la disciplina de aportación del perfil: tras
  // cada alta/edición/borrado se vacía toda la caché, no solo la de esta página.
  const handleExchangesChanged = () => {
    invalidateAllDashboardData();
    return fetchExchanges(true);
  };

  const handleDelete = async (id) => {
    const response = await fetch(`/api/currency-exchanges/${id}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error(await readApiError(response, "No se pudo borrar el cambio de divisa"));
    }

    await handleExchangesChanged();
  };

  const handleEdit = (exchange) => {
    setEditModalData(exchange);
  };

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

  const exchangeMetrics = currentRates
    ? calculateCurrencyExchangeMetrics(exchanges, currentRates.eurToUsd)
    : null;

  return (
    <div className="space-y-6">
      {/* Sin cabecera propia: el título lo da la pestaña y «Actualizar» (el de la cabecera del
          panel) recarga también los cambios */}

      {summary && currentRates && exchangeMetrics && (
        <CurrencySummary
          metrics={exchangeMetrics.summary}
          eurToUsd={currentRates.eurToUsd}
          returns={summary.usdToEur.count}
        />
      )}

      {/* Error */}
      {error && (
        <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl">
          {error}
        </div>
      )}

      {/* Tabla */}
      <CurrencyExchangesTable
        exchanges={exchanges}
        exchangeMetrics={exchangeMetrics}
        onDelete={setDeleting}
        onEdit={handleEdit}
      />

      <QuickAddCurrencyExchange onExchangeAdded={handleExchangesChanged} />

      <EditCurrencyExchangeModal
        exchange={editModalData}
        onClose={() => setEditModalData(null)}
        onSuccess={() => {
          setEditModalData(null);
          handleExchangesChanged();
        }}
      />

      {deleting && (
        <DeleteConfirmModal onClose={() => setDeleting(null)} onDelete={() => handleDelete(deleting.id)}>
          ¿Borrar este cambio de <strong className="text-white">{deleting.fromCurrency} → {deleting.toCurrency}</strong> del{" "}
          {formatDate(deleting.date)}?
        </DeleteConfirmModal>
      )}
    </div>
  );
}
