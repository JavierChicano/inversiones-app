/**
 * Rango y parámetros de la petición de progresión del portfolio (/api/dashboard/stats).
 *
 * Lo comparten el gráfico (ProgressionChart) y la página del dashboard: la página pide las
 * estadísticas con exactamente los mismos parámetros que usaría el gráfico para su rango por
 * defecto y deja la serie en la caché con la misma clave, de modo que el gráfico la reutiliza
 * en vez de hacer una segunda petición idéntica al montarse.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Rango con el que arranca el gráfico. */
export const DEFAULT_PROGRESSION_RANGE = '30d';

const PRESET_RANGE_DAYS = { '7d': 7, '30d': 30, '3m': 90, '1y': 365 };

/** Fecha local en formato de <input type="date"> (YYYY-MM-DD). */
export function toInputDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

/** Medianoche local del día indicado por un valor de <input type="date">; null si no es válido. */
export function parseInputDate(value) {
  if (!value) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

/** Último instante (hora local) del día de `date`. */
export function endOfDay(date) {
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return end;
}

/**
 * Parámetros de la petición para un rango del gráfico.
 * @param {'7d'|'30d'|'3m'|'1y'|'all'|'custom'} timeRange
 * @param {{ from?: string, to?: string }} [customRange] - Solo para `custom` (valores de input date).
 * @param {Date} [now]
 * @returns {{ params: URLSearchParams, cacheKey: string } | null} null si el rango personalizado
 *   todavía no tiene las dos fechas.
 */
export function buildProgressionRequest(timeRange, customRange = {}, now = new Date()) {
  const today = parseInputDate(toInputDate(now)) || new Date(now);
  let fromDate = null;
  let toDate = new Date(today);

  if (PRESET_RANGE_DAYS[timeRange]) {
    fromDate = new Date(today.getTime() - PRESET_RANGE_DAYS[timeRange] * DAY_MS);
  } else if (timeRange === 'custom') {
    fromDate = parseInputDate(customRange.from);
    toDate = parseInputDate(customRange.to) || new Date(today);

    if (!fromDate || !toDate) return null;
  }

  const spanDays = fromDate ? Math.max(1, Math.ceil((toDate - fromDate) / DAY_MS)) : 1000;

  let sampleEvery = 1;
  let maxSnapshots = 240;

  if (spanDays <= 7) {
    sampleEvery = 1;
    maxSnapshots = 220;
  } else if (spanDays <= 30) {
    sampleEvery = 1;
    maxSnapshots = 260;
  } else if (spanDays <= 90) {
    sampleEvery = 2;
    maxSnapshots = 300;
  } else if (spanDays <= 365) {
    sampleEvery = 4;
    maxSnapshots = 365;
  } else {
    sampleEvery = 8;
    maxSnapshots = 420;
  }

  const params = new URLSearchParams({
    onlyProgression: '1',
    sampleEvery: String(sampleEvery),
    maxSnapshots: String(maxSnapshots),
  });

  if (fromDate) {
    params.set('startDate', fromDate.toISOString());
    // `toDate` es la medianoche local del último día: se pide hasta el final de ese día para
    // no dejar fuera sus snapshots y transacciones (en los rangos predefinidos, los de hoy).
    params.set('endDate', endOfDay(toDate).toISOString());
  }

  return { params, cacheKey: `dashboard-progression:${params.toString()}` };
}
