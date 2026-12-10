import { useSyncExternalStore } from 'react';

/**
 * Listas oficiales de festivos (GET /api/markets/holidays), compartidas por todos los
 * componentes que pintan mercados: se piden una sola vez por carga de página.
 *
 * Mientras no llegan (o si la petición falla) vale `null` y los mercados usan solo los festivos
 * calculados por reglas, que ya cubren el caso normal.
 */

const listeners = new Set();
let snapshot = null;
let requested = false;

async function load() {
  try {
    const response = await fetch('/api/markets/holidays');
    if (!response.ok) return;

    const data = await response.json();
    if (data?.calendars && typeof data.calendars === 'object') {
      snapshot = data.calendars;
      for (const listener of listeners) listener();
    }
  } catch {
    // Sin red: se sigue con las reglas.
  }
}

function subscribe(listener) {
  listeners.add(listener);
  if (!requested) {
    requested = true;
    load();
  }
  return () => listeners.delete(listener);
}

/**
 * @returns {{ [calendarId: string]: { years: number[], dates: object }|null }|null}
 */
export function useOfficialHolidays() {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => null
  );
}
