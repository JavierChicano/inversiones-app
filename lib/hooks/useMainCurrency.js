'use client';

import { useMemo } from 'react';
import { useAuth } from '@/context/AuthContext';
import { parseStoredCurrency } from '@/lib/validation/preferences';

/**
 * Pasa de USD a EUR o al revés según `currency`.
 * @param {number} value
 * @param {'EUR'|'USD'} from - moneda de `value`
 * @param {'EUR'|'USD'} to
 * @param {number} eurUsd - dólares por euro (1 EUR = `eurUsd` USD), el precio del asset EURUSD
 */
function convert(value, from, to, eurUsd) {
  const number = Number(value) || 0;
  if (from === to) return number;
  const rate = Number(eurUsd) > 0 ? Number(eurUsd) : 1;
  return from === 'USD' ? number / rate : number * rate;
}

/**
 * Moneda principal del panel, la que el usuario elige en el Perfil (`user.currencyPreference`).
 * Es la de las cifras de cartera y resultados (Vista General, Apalancar, Análisis, resumen del
 * Perfil); lo que tiene una moneda propia no cambia con ella: precios de los activos,
 * Transacciones, Watchlist y Staking en USD, Divisas y la disciplina de aportación en EUR.
 *
 * Todo lo que no sea 'USD' es 'EUR', la moneda con la que nació el panel.
 *
 * @returns {{
 *   currency: 'EUR'|'USD',
 *   secondary: 'EUR'|'USD',
 *   fromUsd: (usd: number, eurUsd: number) => number,
 *   fromEur: (eur: number, eurUsd: number) => number,
 *   pick: (pair: { usd: number, eur: number }|null|undefined) => number,
 *   pickSecondary: (pair: { usd: number, eur: number }|null|undefined) => number,
 * }}
 *   `eurUsd` son siempre dólares por euro (1 EUR = eurUsd USD). `pick` elige de un par
 *   `{ usd, eur }` ya calculado en el servidor el valor en la moneda principal, y
 *   `pickSecondary` el de la otra.
 */
export function useMainCurrency() {
  const { user } = useAuth();
  const currency = parseStoredCurrency(user?.currencyPreference);

  return useMemo(() => {
    const secondary = currency === 'EUR' ? 'USD' : 'EUR';
    const key = currency.toLowerCase();
    const secondaryKey = secondary.toLowerCase();

    return {
      currency,
      secondary,
      fromUsd: (usd, eurUsd) => convert(usd, 'USD', currency, eurUsd),
      fromEur: (eur, eurUsd) => convert(eur, 'EUR', currency, eurUsd),
      pick: (pair) => Number(pair?.[key]) || 0,
      pickSecondary: (pair) => Number(pair?.[secondaryKey]) || 0,
    };
  }, [currency]);
}
