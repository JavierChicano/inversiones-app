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

  // `toDate` es la medianoche local del último día: se pide hasta el final de ese día para no
  // dejar fuera sus snapshots y transacciones (en los rangos predefinidos, los de hoy).
  const spanDays = fromDate ? Math.max(1, Math.ceil((toDate - fromDate) / DAY_MS)) : Infinity;
  return toRequest(fromDate, endOfDay(toDate), spanDays);
}

/** Petición de los snapshots entre dos instantes; sin `from`, de todos */
function toRequest(from, to, spanDays) {
  // Los puntos que dibuja el gráfico: el servidor lee y envía solo esos (los snapshots son horarios)
  const maxSnapshots = spanDays <= 35 ? 60 : spanDays <= 120 ? 90 : spanDays <= 370 ? 130 : 180;

  const params = new URLSearchParams({ onlyProgression: '1', maxSnapshots: String(maxSnapshots) });

  if (from) {
    params.set('startDate', from.toISOString());
    params.set('endDate', to.toISOString());
  }

  return { params, cacheKey: `dashboard-progression:${params.toString()}` };
}

/** La misma fecha y hora, un año antes */
function yearBefore(date) {
  const before = new Date(date);
  before.setFullYear(before.getFullYear() - 1);
  return before;
}

/**
 * Peticiones para comparar un rango del gráfico con las mismas fechas del año anterior.
 *
 * El año anterior se corta en este mismo momento (a la hora en punto siguiente, para que la clave
 * de caché no cambie a cada instante). Con `ytd` se pide además cómo siguió hasta diciembre.
 *
 * @param {'7d'|'30d'|'3m'|'1y'|'ytd'|'custom'} timeRange - `ytd`: desde el 1 de enero
 * @param {{ from?: string, to?: string }} [customRange]
 * @param {Date} [now]
 * @returns {{ current: object, previous: object, rest: object|null,
 *   dates: { from: number, to: number, previousFrom: number, year: number } } | null}
 *   `dates.to`: final del eje; `dates.year`: año en que acaba el periodo
 */
export function buildComparisonRequest(timeRange, customRange = {}, now = new Date()) {
  const isYear = timeRange === 'ytd';
  const range = isYear
    ? { from: toInputDate(new Date(now.getFullYear(), 0, 1)), to: toInputDate(now) }
    : timeRange === 'custom'
      ? customRange
      : { from: toInputDate(new Date(now.getTime() - PRESET_RANGE_DAYS[timeRange] * DAY_MS)), to: toInputDate(now) };
  const from = parseInputDate(range.from);
  const lastDay = parseInputDate(range.to);
  if (!from || !lastDay || from > lastDay || from > now) return null;

  const cut = new Date(Math.min(endOfDay(lastDay), now));
  const previousFrom = yearBefore(from);
  const previousCut = yearBefore(cut);
  if (previousCut.getMinutes() > 0 || previousCut.getSeconds() > 0) previousCut.setHours(previousCut.getHours() + 1, 0, 0, 0);
  const spanDays = Math.max(1, Math.ceil((cut - from) / DAY_MS));

  const yearEnd = endOfDay(new Date(now.getFullYear(), 11, 31));
  const previousYearEnd = yearBefore(yearEnd);
  const restDays = isYear ? Math.floor((previousYearEnd - previousCut) / DAY_MS) : 0;

  return {
    current: buildProgressionRequest('custom', range, now),
    previous: toRequest(previousFrom, previousCut, spanDays),
    rest: restDays > 0 ? toRequest(previousCut, previousYearEnd, restDays) : null,
    dates: {
      from: from.getTime(),
      to: (isYear ? yearEnd : cut).getTime(),
      previousFrom: previousFrom.getTime(),
      year: cut.getFullYear(),
    },
  };
}
