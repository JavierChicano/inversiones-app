"use client";
import QuickAddTransaction from "@/components/dashboard/QuickAddTransaction";
import { useCallback, useEffect, useState, useMemo } from "react";
import { useRefresh } from '@/app/dashboard/layout';
import TransactionsTable from "@/components/dashboard/TransactionsTable";
import { useAuth } from "@/context/AuthContext";
import { useCache } from "@/context/CacheContext";
import TransactionSummary from "@/components/dashboard/TransactionSummary";
import TransactionFilters, { NO_FILTERS } from "@/components/dashboard/TransactionFilters";

export default function TransactionsPage() {
  const { token } = useAuth();
  const { refreshVersion } = useRefresh();
  const { getCachedData, setCachedData, invalidateAllDashboardData } = useCache();
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  const [filters, setFilters] = useState(NO_FILTERS);

  const fetchTransactions = useCallback(async (skipCache = false) => {
    if (!token) return;

    // Intentar obtener datos del caché primero (solo si no se salta)
    if (!skipCache) {
      const cached = getCachedData('transactions');
      if (cached) {
        setTransactions(cached);
        setError(null);
        setLoading(false);
        return;
      }
    }

    try {
      const response = await fetch("/api/transactions", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error("Error al cargar transacciones");
      }

      const data = await response.json();
      setTransactions(data.transactions || []);
      setError(null);
      // Guardar en caché
      setCachedData('transactions', data.transactions || []);
    } catch (err) {
      console.error("Error fetching transactions:", err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token, getCachedData, setCachedData]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions, refreshVersion]);

  // Una transacción cambia el dashboard, el perfil, el staking y los gráficos: tras cada
  // alta/edición/borrado se vacía toda la caché para que ninguna otra página muestre datos viejos.
  const handleTransactionsChanged = () => {
    invalidateAllDashboardData();
    fetchTransactions(true);
  };

  // Filtrar transacciones
  const filteredTransactions = useMemo(() => {
    let result = [...transactions];

    // Filtrar por tipo de asset
    if (filters.assetType !== 'all') {
      result = result.filter(t => {
        const assetType = (t.asset?.type || t.assetType || 'STOCK').toUpperCase();
        return assetType === filters.assetType;
      });
    }

    // Filtrar por tipo
    if (filters.type !== 'all') {
      result = result.filter(t => t.type === filters.type);
    }

    // Filtrar por ticker
    if (filters.ticker) {
      result = result.filter(t => 
        t.assetTicker.toLowerCase().includes(filters.ticker.toLowerCase())
      );
    }

    // Filtrar por fecha desde
    if (filters.from) {
      const fromDate = new Date(filters.from);
      result = result.filter(t => new Date(t.date) >= fromDate);
    }

    // Filtrar por fecha hasta
    if (filters.to) {
      const toDate = new Date(filters.to);
      toDate.setHours(23, 59, 59, 999); // Incluir todo el día
      result = result.filter(t => new Date(t.date) <= toDate);
    }

    return result;
  }, [transactions, filters]);

  const years = useMemo(
    () => [...new Set(transactions.map((t) => new Date(t.date).getFullYear()))].sort((a, b) => b - a),
    [transactions]
  );

  return (
    <div className="space-y-6">
        <QuickAddTransaction onTransactionAdded={handleTransactionsChanged} />

        {!loading && !error && transactions.length > 0 && (
          <>
            <TransactionFilters filters={filters} onChange={setFilters} transactions={filteredTransactions} years={years} />
            <TransactionSummary transactions={filteredTransactions} />
          </>
        )}

        {loading && (
          <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-12 text-center">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
            <p className="text-zinc-400 mt-4">Cargando transacciones...</p>
          </div>
        )}

        {error && (
          <>
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
              <h2 className="text-2xl font-bold text-white mb-2">
                Transacciones
              </h2>
              <p className="text-zinc-400">
                Historial completo de tus operaciones de compra y venta,
                ordenadas de más reciente a más antiguo.
              </p>
            </div>
            <div className="bg-red-500/10 border border-red-500/50 rounded-xl p-6">
              <p className="text-red-400">⚠️ {error}</p>
            </div>
          </>
        )}

        {!loading && !error && (
          <TransactionsTable
            data={filteredTransactions}
            allTransactions={transactions}
            onTransactionUpdated={handleTransactionsChanged}
          />
        )}
      </div>
  );
}
