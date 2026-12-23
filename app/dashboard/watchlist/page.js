"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import WatchlistCards from "@/components/dashboard/WatchlistCards";
import WatchlistItemModal from "@/components/dashboard/WatchlistItemModal";
import DeleteConfirmModal from "@/components/dashboard/DeleteConfirmModal";
import HeaderAction from "@/components/dashboard/HeaderAction";
import { useAuth } from "@/context/AuthContext";
import { useCache } from "@/context/CacheContext";
import { useRefresh } from '@/app/dashboard/layout';
import { assertApiOk } from "@/lib/hooks/formHelpers";
import { formatSignedPercent } from "@/lib/utils/formatters";
import { sortWatchlist } from "@/lib/utils/watchlist";

const VIEWS = [
  { value: "all", label: "Todos", matches: () => true },
  { value: "BUY", label: "En compra", matches: ({ status }) => status.signal === "BUY" },
  { value: "SELL", label: "En venta", matches: ({ status }) => status.signal === "SELL" },
];

/** Resumen de la lista en una frase. `entries` viene ordenada: el primero es el más cercano */
function summarize(entries) {
  const reached = entries.filter(({ status }) => status.signal).length;
  if (reached > 0) return `${reached} ${reached === 1 ? "ha llegado" : "han llegado"} a tu precio`;

  const { item, status } = entries[0];
  if (status.distance === null) return "Añade un precio de compra o de venta para ver cuánto falta";
  const isBuy = status.buy && Math.abs(status.buy.gap) === status.distance;
  const gap = formatSignedPercent((isBuy ? status.buy : status.sell).gap, 1);
  return `Ninguno ha llegado a tu precio · el más cerca, ${item.assetTicker}, a ${gap} de la ${isBuy ? "compra" : "venta"}`;
}

export default function WatchlistPage() {
  const { token } = useAuth();
  const { refreshVersion } = useRefresh();
  const { invalidateAllDashboardData } = useCache();
  const [watchlist, setWatchlist] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  // Formulario abierto: { item: null } es un alta; con `item`, una edición
  const [form, setForm] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [view, setView] = useState("all");
  const [existingAssets, setExistingAssets] = useState([]);

  const fetchWatchlist = useCallback(async () => {
    try {
      const token = localStorage.getItem("auth_token");
      // Si no hay token, no hacemos la llamada y paramos aquí.
      if (!token) {
        console.log("Esperando token...");
        return;
      }
      const response = await fetch("/api/watchlist", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) throw new Error("Error fetching watchlist");

      const data = await response.json();
      setWatchlist(data.watchlist || []);
    } catch (error) {
      console.error("Error fetching watchlist:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchExistingAssets = useCallback(async () => {
    try {
      const token = localStorage.getItem("auth_token");
      if (!token) return;
      const response = await fetch("/api/assets", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) throw new Error("Error fetching assets");

      const data = await response.json();
      setExistingAssets(data.assets || []);
    } catch (error) {
      console.error("Error fetching assets:", error);
    }
  }, []);

  useEffect(() => {
    if (token) {
      fetchWatchlist();
      fetchExistingAssets();
    }
  }, [token, refreshVersion, fetchWatchlist, fetchExistingAssets]);

  // Alta y edición relanzan el error con el mensaje de la API: el modal que las llama lo muestra
  // y se queda abierto, en lugar de cerrarse como si el cambio se hubiera guardado.
  const handleAddToWatchlist = async (item) => {
    if (!token) {
      throw new Error("Tu sesión ha expirado. Por favor, recarga la página.");
    }

    const response = await fetch("/api/watchlist", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(item),
    });

    await assertApiOk(response, "No se pudo añadir el activo a la watchlist");

    invalidateAllDashboardData();
    await fetchWatchlist();
  };

  const handleDeleteFromWatchlist = async (id) => {
    if (!token) {
      throw new Error("Tu sesión ha expirado. Por favor, recarga la página.");
    }

    const response = await fetch(`/api/watchlist/${id}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    await assertApiOk(response, "No se pudo borrar el activo de la watchlist");

    invalidateAllDashboardData();
    await fetchWatchlist();
  };

  const handleEditWatchlist = async (id, updates) => {
    if (!token) {
      throw new Error("Tu sesión ha expirado. Por favor, recarga la página.");
    }

    const response = await fetch(`/api/watchlist/${id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(updates),
    });

    await assertApiOk(response, "No se pudo actualizar la watchlist");

    invalidateAllDashboardData();
    await fetchWatchlist();
  };

  const entries = useMemo(() => sortWatchlist(watchlist), [watchlist]);
  const visible = entries.filter(VIEWS.find(({ value }) => value === view).matches);

  return (
    <>
      <div className="space-y-6">
        {/* Sin cabecera propia: el título lo da la pestaña, la acción principal va en la cabecera
            del panel y su «Actualizar» recarga también esta lista */}
        <HeaderAction label="Añadir activo" title="Añadir activo a la watchlist" onClick={() => setForm({ item: null })} />

        {isLoading ? (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 py-12 text-center text-zinc-400">
            Cargando watchlist...
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-8 text-center text-sm text-zinc-400">
            No tienes activos en tu watchlist. Añade uno y, si quieres, su precio de compra y de venta.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <div>
                <h3 className="font-semibold text-white">
                  {entries.length} {entries.length === 1 ? "activo" : "activos"} en seguimiento
                </h3>
                <p className="mt-0.5 text-sm tabular-nums text-zinc-500">{summarize(entries)}</p>
              </div>

              <div role="radiogroup" aria-label="Mostrar" className="flex h-9 w-full rounded-full border border-zinc-700/80 p-0.5 sm:w-auto">
                {VIEWS.map(({ value, label, matches }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={view === value}
                    onClick={() => setView(value)}
                    className={`flex-1 cursor-pointer whitespace-nowrap rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-300 ${
                      view === value ? "sky-selected" : "border-transparent text-zinc-400 hover:text-zinc-100"
                    }`}
                  >
                    {label} {entries.filter(matches).length}
                  </button>
                ))}
              </div>
            </div>

            {visible.length > 0 ? (
              <WatchlistCards
                entries={visible}
                onEdit={(item, focusField) => setForm({ item, focusField })}
                onDelete={setDeleting}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-8 text-center text-sm text-zinc-400">
                Ningún activo ha llegado a tu precio de {view === "BUY" ? "compra" : "venta"}.
              </div>
            )}
          </>
        )}
      </div>

      {form && (
        <WatchlistItemModal
          key={form.item?.id ?? "new"}
          item={form.item}
          focusField={form.focusField}
          onClose={() => setForm(null)}
          onSave={form.item ? (values) => handleEditWatchlist(form.item.id, values) : handleAddToWatchlist}
          existingAssets={existingAssets}
        />
      )}

      {deleting && (
        <DeleteConfirmModal onClose={() => setDeleting(null)} onDelete={() => handleDeleteFromWatchlist(deleting.id)}>
          ¿Borrar <strong className="text-white">{deleting.assetTicker}</strong> de tu watchlist?
        </DeleteConfirmModal>
      )}
    </>
  );
}
