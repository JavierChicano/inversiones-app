'use client';

import { useCallback, useEffect, useState } from 'react';
import DeleteConfirmModal from '@/components/dashboard/DeleteConfirmModal';
import { useAuth } from '@/context/AuthContext';
import { DEFAULT_SKY, localHour, skyColor } from '@/components/home/dialGeometry';
import { assertApiOk } from '@/lib/hooks/formHelpers';
import { useNowMinute } from '@/lib/hooks/useNow';
import { useRefreshOnReturn } from '@/lib/hooks/useRefreshOnReturn';
import CapitalChart from './CapitalChart';
import CurrentRound from './CurrentRound';
import RoundHistory from './RoundHistory';
import Standings from './Standings';
import { CARD } from './simulationText';

const NO_CONNECTION = 'No se pudo conectar con el servidor. Inténtalo de nuevo.';

/** Pide el estado de la simulación. Nunca lanza: devuelve qué ha pasado */
async function fetchSimulation() {
  const token = localStorage.getItem('auth_token');
  if (!token) return {};

  try {
    const response = await fetch('/api/simulation', { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 401) return { unauthorized: true };
    await assertApiOk(response, 'No se pudo cargar la simulación');
    return { state: await response.json() };
  } catch (error) {
    console.error('Error cargando la simulación:', error);
    return { error: error instanceof TypeError ? NO_CONNECTION : error.message };
  }
}

/**
 * «Simulación IA»: la semana abierta o en curso, la clasificación, la curva de capital y el historial.
 *
 * El acceso ya lo ha decidido el servidor (app/simulacion/page.js) y cada ruta de la API lo vuelve
 * a comprobar. Aquí solo se cubre el mismo caso que en el panel: cookie válida pero sin token en el
 * navegador (sesión cerrada en otra pestaña, almacenamiento borrado...). Sin token no se pueden
 * pedir datos, así que se cierra la sesión del todo y se vuelve al inicio.
 */
export default function SimulationShell() {
  const { isHydrated, token, logout } = useAuth();
  const now = useNowMinute();
  const hasNoSession = isHydrated && !token;
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState(null);
  // Respuesta que se va a quitar: { entry, model }
  const [removing, setRemoving] = useState(null);
  // Semana que se mira arriba (su lunes); null = la actual. La elige el selector o el historial
  const [selectedWeek, setSelectedWeek] = useState(null);

  useEffect(() => {
    if (hasNoSession) logout();
  }, [hasNoSession, logout]);

  // Resultado de pedir el estado: se aplica fuera del efecto, cuando llega la respuesta
  const apply = useCallback(
    (result) => {
      if (result.unauthorized) logout();
      else if (result.error) setLoadError(result.error);
      else if (result.state) {
        setState(result.state);
        setLoadError(null);
      }
    },
    [logout]
  );

  const load = useCallback(() => fetchSimulation().then(apply), [apply]);

  useEffect(() => {
    if (token) fetchSimulation().then(apply);
  }, [token, apply]);

  const markFresh = useRefreshOnReturn(load);

  /** @returns {Promise<{ ok: boolean, error?: string, errors?: string[] }>} */
  const importResponse = async (model, text, chosenModel = '') => {
    try {
      const response = await fetch('/api/simulation/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ model, response: text, chosenModel }),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        return { ok: false, error: body?.error || 'No se pudo importar la respuesta', errors: Array.isArray(body?.errors) ? body.errors : [] };
      }

      await load();
      markFresh();
      return { ok: true };
    } catch {
      return { ok: false, error: NO_CONNECTION, errors: [] };
    }
  };

  const removeResponse = async () => {
    const response = await fetch(`/api/simulation/entries/${removing.entry.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    await assertApiOk(response, 'No se pudo quitar la respuesta');
    await load();
    markFresh();
  };

  // Desde el historial: abrir arriba una semana pasada, con sus tesis y su recorrido de precio
  const openWeek = (weekStart) => {
    setSelectedWeek(weekStart);
    document.getElementById('semana')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (hasNoSession) {
    return <div className="min-h-screen bg-background" />;
  }

  return (
    <div
      className="sky-tint min-h-screen bg-background"
      style={{ '--sky': now === null ? DEFAULT_SKY : skyColor(localHour(now)) }}
    >
      <main className="mx-auto max-w-480 px-4 pt-6 pb-8 sm:px-6 lg:px-8">
        <header className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-xl font-bold text-zinc-50">Simulación IA</h1>
          <span className="sky-selected rounded-full border px-2.5 py-0.5 text-xs font-medium">Privado</span>
        </header>

        {loadError && (
          <p role="alert" className="mb-6 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
            {loadError}
          </p>
        )}

        {state === null ? (
          !loadError && <div aria-busy="true" aria-label="Cargando la simulación" className={`${CARD} h-96 animate-pulse`} />
        ) : (
          <div className="space-y-10">
            {state.priceWarning && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{state.priceWarning}</p>
            )}
            <CurrentRound
              state={state}
              selected={selectedWeek}
              onSelect={setSelectedWeek}
              onImport={importResponse}
              onRemove={(entry, model) => setRemoving({ entry, model })}
            />
            <Standings state={state} />
            {/* Con solo el punto de inicio todavía no hay curva que pintar */}
            {state.curve.length > 1 && <CapitalChart state={state} />}
            <RoundHistory state={state} onOpenWeek={openWeek} />
          </div>
        )}
      </main>

      {removing && (
        <DeleteConfirmModal onClose={() => setRemoving(null)} onDelete={removeResponse}>
          ¿Quitar la respuesta de {removing.model.name} de esta semana? Podrás importar otra hasta la apertura.
        </DeleteConfirmModal>
      )}
    </div>
  );
}
