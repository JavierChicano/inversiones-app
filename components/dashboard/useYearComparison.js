'use client';

import { useEffect, useState } from 'react';
import { useCache } from '@/context/CacheContext';
import { buildYearComparison } from '@/lib/utils/yearComparison';
import { buildComparisonRequest } from './progressionRange';
import { fetchProgression } from './progressionRequest';

/**
 * Datos de «Frente a <año pasado>» del gráfico de progresión. Solo pide algo con `enabled`.
 * @param {{ enabled: boolean, range: string, customRange: { from: string, to: string }, version: any }} options
 *   `version`: cambia cuando hay que volver a pedir los datos del mismo periodo
 * @returns {{ comparison: object|null, loading: boolean, error: boolean }} `comparison` suma a
 *   `buildYearComparison` las fechas del periodo (`from`, `to`, `cut`) y los dos años
 */
export function useYearComparison({ enabled, range, customRange, version }) {
  const { getCachedData, setCachedData, PROGRESSION_CACHE_DURATION } = useCache();
  const [state, setState] = useState({ key: null, comparison: null, error: false });
  const { from, to } = customRange;
  const key = range === 'custom' ? `custom|${from}|${to}` : range;

  useEffect(() => {
    const token = localStorage.getItem('auth_token');
    if (!enabled || !token) return undefined;

    // null con las fechas sin rellenar o del revés: no hay nada que comparar
    const request = buildComparisonRequest(range, { from, to });

    let isCancelled = false;
    const load = (item) =>
      item ? fetchProgression(item, { token, getCachedData, setCachedData, ttl: PROGRESSION_CACHE_DURATION }) : { progression: [] };

    Promise.all([request?.current, request?.previous, request?.rest].map(load))
      .then(([current, previous, rest]) => {
        if (isCancelled) return;
        if (!request) {
          setState({ key, comparison: null, error: false });
          return;
        }
        const series = { current: current.progression, previous: previous.progression, rest: rest.progression };
        const { dates } = request;
        setState({ key, comparison: { ...buildYearComparison(series, dates), ...dates }, error: false });
      })
      .catch((error) => {
        console.error('Error cargando la comparación con el año pasado:', error);
        // Si ya se estaba viendo este periodo, se deja lo que hay
        if (!isCancelled) setState((prev) => (prev.key === key && prev.comparison ? prev : { key, comparison: null, error: true }));
      });

    return () => {
      isCancelled = true;
    };
  }, [enabled, range, from, to, key, version, getCachedData, setCachedData, PROGRESSION_CACHE_DURATION]);

  const isCurrent = state.key === key;
  return { comparison: isCurrent ? state.comparison : null, loading: !isCurrent, error: isCurrent && state.error };
}
