'use client';

import { useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useNowMinute } from '@/lib/hooks/useNow';
import { useOfficialHolidays } from '@/lib/hooks/useOfficialHolidays';
import { readApiError } from '@/lib/hooks/formHelpers';
import { MARKETS, MARKET_IDS, getMarketState } from '@/lib/utils/marketSessions';
import { buildMarketRow } from '@/components/markets/marketText';

/** Ancla del menú de usuario ("Mercados de la barra"): llegar con ella abre la lista */
const ANCHOR = '#mercados';

function subscribeToHash(callback) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

/**
 * Selector de los mercados que el usuario ve en la barra de navegación: todos, algunos o ninguno.
 * Plegado por defecto en una línea ("7 de 7 · Tokio, Madrid…"); al desplegarlo, cada mercado es
 * una píldora que se marca o desmarca. Cada cambio se guarda al momento
 * (PATCH /api/profile/preferences) y la barra se actualiza al recibir la respuesta.
 */
export default function MarketPreferences() {
  const { token, user, updateUser } = useAuth();
  const now = useNowMinute();
  const officialHolidays = useOfficialHolidays();
  const listId = useId();

  // Abierto si el usuario lo abre, o si llega con el ancla del menú y aún no lo ha tocado
  const [toggled, setToggled] = useState(null);
  const openedByAnchor = useSyncExternalStore(subscribeToHash, () => window.location.hash === ANCHOR, () => false);
  const isOpen = toggled ?? openedByAnchor;

  // Selección mostrada mientras hay cambios sin confirmar; `null` = la guardada
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const [error, setError] = useState('');

  // Las pulsaciones rápidas no lanzan peticiones en paralelo: se envía siempre la última selección
  const queuedRef = useRef(null);
  const isSavingRef = useRef(false);

  const savedIds = user?.navbarMarkets ?? MARKET_IDS;
  const selectedIds = draft ?? savedIds;

  const rows = useMemo(
    () =>
      MARKETS.map((market) =>
        buildMarketRow(market, now === null ? null : getMarketState(market, now, officialHolidays), now)
      ),
    [now, officialHolidays]
  );

  const flush = async () => {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setStatus('saving');
    setError('');

    let savedUser = null;
    let failure = '';

    while (queuedRef.current) {
      const ids = queuedRef.current;
      queuedRef.current = null;

      try {
        const response = await fetch('/api/profile/preferences', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          // Con todos marcados se guarda el valor por defecto: así entran también los que se añadan
          body: JSON.stringify({ navbarMarkets: ids.length === MARKET_IDS.length ? null : ids }),
        });

        if (!response.ok) {
          failure = await readApiError(response, 'No se pudieron guardar los mercados');
          break;
        }

        savedUser = (await response.json()).user;
      } catch {
        failure = 'No se pudo conectar con el servidor. Tu selección no se ha guardado.';
        break;
      }
    }

    isSavingRef.current = false;
    queuedRef.current = null;

    if (savedUser) updateUser(savedUser);
    // Con error se vuelve a lo último que el servidor confirmó
    setDraft(null);
    setStatus(failure ? 'error' : 'saved');
    setError(failure);
  };

  const select = (ids) => {
    const ordered = MARKET_IDS.filter((id) => ids.includes(id));
    setDraft(ordered);
    queuedRef.current = ordered;
    flush();
  };

  const toggle = (id) => {
    select(selectedIds.includes(id) ? selectedIds.filter((current) => current !== id) : [...selectedIds, id]);
  };

  const selectedNames = rows.filter((row) => selectedIds.includes(row.id)).map((row) => row.name);
  const summary =
    selectedNames.length === 0
      ? 'Ninguno: la barra no muestra mercados'
      : `${selectedNames.length} de ${MARKET_IDS.length} · ${selectedNames.join(', ')}`;

  return (
    <div className="min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-white">Mercados en la barra superior</h3>
          {/* Una sola línea: el resumen no cambia de alto al marcar o desmarcar */}
          <p className="mt-1 truncate text-xs text-zinc-500" aria-live="polite" title={summary}>
            {summary}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3 max-sm:flex-row-reverse max-sm:justify-end">
          {/* Hueco de ancho fijo para el estado: aparecer y desaparecer no mueve el botón */}
          <span className="w-16 text-right text-xs" aria-live="polite">
            {status === 'saving' && <span className="text-zinc-500">Guardando…</span>}
            {status === 'saved' && <span className="text-emerald-400">Guardado</span>}
          </span>
          <button
            type="button"
            onClick={() => setToggled(!isOpen)}
            aria-expanded={isOpen}
            aria-controls={listId}
            className="btn-secondary !px-3 !py-1.5 text-xs"
          >
            {isOpen ? 'Cerrar' : 'Elegir'}
            <svg
              viewBox="0 0 12 12"
              fill="none"
              aria-hidden="true"
              className={`ml-1.5 h-3 w-3 transition-transform ${isOpen ? 'rotate-180' : ''}`}
            >
              <path d="M3 4.5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      {isOpen && (
        <div id={listId} className="mt-3">
          <div className="flex flex-wrap gap-2">
            {rows.map((row) => {
              const isSelected = selectedIds.includes(row.id);

              return (
                <button
                  key={row.id}
                  type="button"
                  role="switch"
                  aria-checked={isSelected}
                  onClick={() => toggle(row.id)}
                  title={row.status ? `${row.name} · ${row.status} · ${row.change}` : row.name}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-300 ${
                    isSelected
                      ? 'sky-selected hover:brightness-110'
                      : 'border-zinc-700/70 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
                >
                  {/* El mismo color que identifica al mercado en la barra y en el reloj del inicio */}
                  <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                  {row.name}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => select(MARKET_IDS)}
              disabled={selectedIds.length === MARKET_IDS.length}
              className="btn-secondary !px-3 !py-1 text-xs"
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => select([])}
              disabled={selectedIds.length === 0}
              className="btn-secondary !px-3 !py-1 text-xs"
            >
              Ninguno
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="mt-3 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-2 text-sm text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
