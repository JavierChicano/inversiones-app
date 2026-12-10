'use client';

import { useMemo, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useNowMinute } from '@/lib/hooks/useNow';
import { useOfficialHolidays } from '@/lib/hooks/useOfficialHolidays';
import { readApiError } from '@/lib/hooks/formHelpers';
import { MARKETS, MARKET_IDS, getMarketState } from '@/lib/utils/marketSessions';
import { buildMarketRow } from '@/components/markets/marketText';

/**
 * Selector de los mercados que el usuario ve en la barra de navegación: todos, algunos o ninguno.
 * Cada cambio se guarda al momento (PATCH /api/profile/preferences) y la barra se actualiza al
 * recibir la respuesta.
 */
export default function MarketPreferences() {
  const { token, user, updateUser } = useAuth();
  const now = useNowMinute();
  const officialHolidays = useOfficialHolidays();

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

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-400" aria-live="polite">
          {selectedIds.length === 0
            ? 'Ninguno: la barra no muestra mercados.'
            : `${selectedIds.length} de ${MARKET_IDS.length} en la barra.`}
          {status === 'saving' && <span className="ml-2 text-zinc-500">Guardando…</span>}
          {status === 'saved' && <span className="ml-2 text-emerald-400">Guardado</span>}
        </p>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => select(MARKET_IDS)}
            disabled={selectedIds.length === MARKET_IDS.length}
            className="btn-secondary rounded-lg !py-1.5"
          >
            Todos
          </button>
          <button
            type="button"
            onClick={() => select([])}
            disabled={selectedIds.length === 0}
            className="btn-secondary rounded-lg !py-1.5"
          >
            Ninguno
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {rows.map((row) => {
          const isSelected = selectedIds.includes(row.id);

          return (
            <button
              key={row.id}
              type="button"
              role="switch"
              aria-checked={isSelected}
              onClick={() => toggle(row.id)}
              className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300/60 ${
                isSelected
                  ? 'border-cyan-300/25 bg-cyan-300/10 hover:bg-cyan-300/15'
                  : 'border-zinc-700/70 bg-zinc-900/60 hover:border-zinc-600 hover:bg-zinc-900'
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                  isSelected ? 'border-cyan-300/60 bg-cyan-300/20 text-cyan-100' : 'border-zinc-600 text-transparent'
                }`}
              >
                <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
                  <path d="M2.5 6.5l2.5 2.5 4.5-5.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>

              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-medium ${isSelected ? 'text-white' : 'text-zinc-300'}`}>
                  {/* El mismo color que identifica al mercado en la barra y en el reloj del inicio */}
                  <span
                    aria-hidden="true"
                    className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
                    style={{ backgroundColor: row.color }}
                  />
                  {row.name}
                  <span className="ml-2 text-xs font-normal text-zinc-500">{row.venues}</span>
                </span>
                <span className="mt-0.5 block min-h-4 truncate text-xs text-zinc-500">
                  {row.status && `${row.status} · ${row.change.charAt(0).toLowerCase()}${row.change.slice(1)}`}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {error && (
        <p className="mt-3 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-2 text-sm text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
