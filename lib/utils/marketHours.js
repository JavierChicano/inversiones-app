/**
 * Horario de la bolsa de EE. UU. (NYSE / Nasdaq) para el refresco de precios.
 * Los festivos salen del calendario común de mercados (lib/utils/marketHolidays.js), que los
 * calcula por reglas para cualquier año, incluido el "día observado" (sábado → viernes anterior,
 * domingo → lunes siguiente).
 */

import { easterSunday, getHolidayName, listHolidays } from './marketHolidays.js';

export { easterSunday };

const NY_TIME_ZONE = 'America/New_York';

/**
 * Festivos de mercado de un año en formato 'YYYY-MM-DD'.
 * @param {number} year
 * @returns {string[]}
 */
export function getUSMarketHolidays(year) {
  return listHolidays('nyse', year);
}

/**
 * @param {string} dateKey - 'YYYY-MM-DD'
 * @returns {boolean}
 */
export function isUSMarketHoliday(dateKey) {
  return getHolidayName('nyse', dateKey) !== null;
}

const nyFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: NY_TIME_ZONE,
  hourCycle: 'h23',
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/**
 * Fecha y hora en Nueva York descompuesta.
 * @param {Date} [date]
 * @returns {{ dateKey: string, weekday: number, hours: number, minutes: number }}
 */
export function getNewYorkTime(date = new Date()) {
  const parts = {};
  for (const part of nyFormatter.formatToParts(date)) {
    parts[part.type] = part.value;
  }

  return {
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: WEEKDAYS[parts.weekday] ?? 0,
    hours: Number(parts.hour) % 24,
    minutes: Number(parts.minute),
  };
}

// El mercado abre a las 9:30 ET. La ventana de actualización se extiende hasta las 16:30 ET
// para que el cron posterior al cierre (16:00) capture el precio final del día.
const MARKET_OPEN_MINUTES = 9 * 60 + 30;
const UPDATE_WINDOW_CLOSE_MINUTES = 16 * 60 + 30;

/**
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isUSMarketOpen(now = new Date()) {
  const ny = getNewYorkTime(now);

  if (ny.weekday === 0 || ny.weekday === 6) return false;
  if (isUSMarketHoliday(ny.dateKey)) return false;

  const totalMinutes = ny.hours * 60 + ny.minutes;
  return totalMinutes >= MARKET_OPEN_MINUTES && totalMinutes < UPDATE_WINDOW_CLOSE_MINUTES;
}

/**
 * Determina si se debe actualizar un asset según su tipo y el estado del mercado
 * @param {string} assetType - 'CRYPTO', 'STOCK', 'INDEX' o 'FIAT'
 * @param {Date} [now]
 * @returns {boolean}
 */
export function shouldUpdateAsset(assetType, now = new Date()) {
  if (assetType === 'CRYPTO' || assetType === 'FIAT') return true;
  if (assetType === 'STOCK' || assetType === 'INDEX') return isUSMarketOpen(now);
  return false;
}

/**
 * Información del estado del mercado para logging
 * @param {Date} [now]
 */
export function getMarketStatus(now = new Date()) {
  const isOpen = isUSMarketOpen(now);
  const etTime = now.toLocaleString('en-US', {
    timeZone: NY_TIME_ZONE,
    hour12: true,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return {
    isOpen,
    etTime,
    message: isOpen ? 'Mercado US ABIERTO' : 'Mercado US CERRADO',
  };
}
