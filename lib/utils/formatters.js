/**
 * Utilidades de formateo para la aplicación: el único sitio donde se decide cómo se escribe una
 * cifra. Todas las pantallas usan el mismo formato, el español:
 *  - punto de miles siempre, también en cifras de cuatro dígitos ("1.022,05 €"; el formato
 *    español del navegador no las agrupa si no se le pide con `useGrouping: 'always'`);
 *  - coma decimal y signo menos tipográfico ("−8,05 %", no "-8.05%");
 *  - el símbolo de la moneda detrás y sin código de país ("22.771,26 $", no "$22,771.26" ni
 *    "22.771,26 US$");
 *  - el "+" solo en resultados (ganancia o pérdida), con las funciones `formatSigned*`; nunca en
 *    un porcentaje de aciertos o en un peso;
 *  - las cantidades de acciones o tokens, con todos sus decimales.
 *
 * Las instancias de Intl.NumberFormat se cachean: crearlas es costoso y las tablas llaman a estas
 * funciones cientos de veces por render.
 */

const LOCALE = 'es-ES';
const MINUS_SIGN = '\u2212';
const NBSP = '\u00A0';

/** Decimales con los que se enseña una cantidad: en la práctica, todos los que tiene */
const QUANTITY_MAX_DECIMALS = 10;

const numberFormatCache = new Map();

function getNumberFormat(options) {
  const key = JSON.stringify(options);
  let formatter = numberFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(LOCALE, { useGrouping: 'always', ...options });
    numberFormatCache.set(key, formatter);
  }
  return formatter;
}

/**
 * Formatea con las reglas comunes. `signDisplay: 'negative'` evita el "-0,00" de los negativos
 * que redondean a cero; el guion de Intl se cambia por el signo menos tipográfico.
 */
function format(value, options) {
  return getNumberFormat({ signDisplay: 'negative', ...options })
    .format(safeNumber(value))
    .replace('-', MINUS_SIGN);
}

function safeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function currencyOptions(currency, decimals) {
  return {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  };
}

/**
 * Formatea un número de días en un formato legible (días, meses, años)
 * @param {number} days - Número de días
 * @returns {string} - Tiempo formateado (ej: "15d", "3m 15d", "1a 3m")
 */
export function formatHoldingTime(days) {
  const safeDays = Math.max(0, Math.floor(safeNumber(days)));

  if (safeDays < 30) {
    return `${safeDays}d`;
  } else if (safeDays < 365) {
    const months = Math.floor(safeDays / 30);
    const remainingDays = safeDays % 30;
    return remainingDays > 0 ? `${months}m ${remainingDays}d` : `${months}m`;
  }

  const years = Math.floor(safeDays / 365);
  const remainingMonths = Math.floor((safeDays % 365) / 30);
  return remainingMonths > 0 ? `${years}a ${remainingMonths}m` : `${years}a`;
}

/**
 * Formatea un número de días en formato largo legible (para descripciones)
 * @param {number} days - Número de días
 * @returns {string} - Tiempo formateado (ej: "15 días", "3 meses 15 días", "1 año 3 meses")
 */
export function formatHoldingTimeLong(days) {
  const safeDays = Math.max(0, Math.floor(safeNumber(days)));

  if (safeDays < 30) {
    return `${safeDays} ${safeDays === 1 ? 'día' : 'días'}`;
  } else if (safeDays < 365) {
    const months = Math.floor(safeDays / 30);
    const remainingDays = safeDays % 30;
    if (remainingDays > 0) {
      return `${months} ${months === 1 ? 'mes' : 'meses'} ${remainingDays} ${remainingDays === 1 ? 'día' : 'días'}`;
    }
    return `${months} ${months === 1 ? 'mes' : 'meses'}`;
  }

  const years = Math.floor(safeDays / 365);
  const remainingMonths = Math.floor((safeDays % 365) / 30);
  if (remainingMonths > 0) {
    return `${years} ${years === 1 ? 'año' : 'años'} ${remainingMonths} ${remainingMonths === 1 ? 'mes' : 'meses'}`;
  }
  return `${years} ${years === 1 ? 'año' : 'años'}`;
}

/**
 * Importe en una moneda (ej: "1.234,56 €", "22.771,26 $", "−50,00 €")
 * @param {number} value - Importe
 * @param {string} [currency] - Código ISO ('EUR' o 'USD')
 * @param {{ decimals?: number }} [options] - decimales fijos (2 por defecto; 0 en ejes de gráficos)
 * @returns {string}
 */
export function formatCurrency(value, currency = 'EUR', { decimals = 2 } = {}) {
  return format(value, currencyOptions(currency, decimals));
}

/**
 * Importe en dólares (ej: "1.234,56 $"): la moneda de cotización de los activos y de las operaciones
 * @param {number} value
 * @param {{ decimals?: number }} [options]
 * @returns {string}
 */
export function formatUsd(value, options) {
  return formatCurrency(value, 'USD', options);
}

/**
 * Resultado (ganancia o pérdida) con signo explícito: "+1.234,56 €", "−50,00 €", "0,00 €"
 * @param {number} value - Importe
 * @param {string} [currency] - Código ISO ('EUR' o 'USD')
 * @param {{ decimals?: number }} [options]
 * @returns {string}
 */
export function formatSignedCurrency(value, currency = 'EUR', { decimals = 2 } = {}) {
  return format(value, { ...currencyOptions(currency, decimals), signDisplay: 'exceptZero' });
}

/**
 * Número sin unidad (ej: "1.234,5", tipos de cambio como "1,1712")
 * @param {number} value
 * @param {{ minimumFractionDigits?: number, maximumFractionDigits?: number }} [options]
 * @returns {string}
 */
export function formatNumber(value, { minimumFractionDigits = 0, maximumFractionDigits = 2 } = {}) {
  return format(value, { minimumFractionDigits, maximumFractionDigits: Math.max(minimumFractionDigits, maximumFractionDigits) });
}

/**
 * Tipo de cambio con decimales fijos (ej: "1,1712")
 * @param {number} value
 * @param {number} [decimals]
 * @returns {string}
 */
export function formatRate(value, decimals = 4) {
  return formatNumber(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/**
 * Cantidad de acciones o tokens con todos sus decimales (ej: "75,30735029", "1.234,50")
 * @param {number} value
 * @param {{ minimumFractionDigits?: number, maximumFractionDigits?: number }} [options]
 * @returns {string}
 */
export function formatQuantity(value, { minimumFractionDigits = 2, maximumFractionDigits = QUANTITY_MAX_DECIMALS } = {}) {
  return formatNumber(value, { minimumFractionDigits, maximumFractionDigits });
}

/**
 * Movimiento de una cantidad con su sentido (ej: "+2,50" al aportar, "−1,25" al retirar, "0,00")
 * @param {number} value
 * @param {{ minimumFractionDigits?: number, maximumFractionDigits?: number }} [options]
 * @returns {string}
 */
export function formatSignedQuantity(value, { minimumFractionDigits = 2, maximumFractionDigits = QUANTITY_MAX_DECIMALS } = {}) {
  return format(value, { minimumFractionDigits, maximumFractionDigits, signDisplay: 'exceptZero' });
}

/**
 * Variación o rentabilidad con signo explícito (ej: "+12,35 %", "−3,00 %", "0,00 %")
 * @param {number} value - en puntos porcentuales (12.35 = 12,35 %)
 * @param {number} [decimals]
 * @returns {string}
 */
export function formatSignedPercent(value, decimals = 2) {
  const number = format(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, signDisplay: 'exceptZero' });
  return `${number}${NBSP}%`;
}

/**
 * Porcentaje sin "+" (ej: "12,35 %", "100 %"): pesos, aciertos, APY...
 * @param {number} value - en puntos porcentuales (12.35 = 12,35 %)
 * @param {number} [decimals]
 * @returns {string}
 */
export function formatPercent(value, decimals = 2) {
  return `${format(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${NBSP}%`;
}

/**
 * Formatea una fecha en formato corto español (ej: "15 ene 2026"). Devuelve '-' si no es válida.
 * @param {*} value
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string}
 */
export function formatDate(value, options = { day: '2-digit', month: 'short', year: 'numeric' }) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('es-ES', options);
}

/**
 * Convierte una clave de mes 'YYYY-MM' en texto legible
 * @param {string} monthKey - Mes en formato 'YYYY-MM'
 * @returns {string} - Mes formateado (ej: "agosto 2025")
 */
export function formatMonthYear(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || '';

  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(year, month - 1, 1);
  const monthName = date.toLocaleDateString('es-ES', { month: 'long' });

  return `${monthName} ${year}`;
}

/**
 * Formatea el periodo de un informe
 * @param {string} periodStart - Mes inicial 'YYYY-MM'
 * @param {string} periodEnd - Mes final 'YYYY-MM'
 * @returns {string} - Periodo formateado (ej: "agosto 2025 - agosto 2026")
 */
export function formatReportPeriod(periodStart, periodEnd) {
  const start = formatMonthYear(periodStart);
  const end = formatMonthYear(periodEnd);

  if (!start) return end;
  if (!end || start === end) return start;

  return `${start} - ${end}`;
}

/**
 * Formatea fecha y hora en formato corto español (ej: "15 ene 2026, 10:30"). Devuelve '-' si no es válida.
 * @param {*} value
 * @returns {string}
 */
export function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Convierte una fecha al valor que espera un <input type="datetime-local"> (hora local, 'YYYY-MM-DDTHH:mm').
 * @param {Date|string|number} [value] por defecto ahora
 * @returns {string}
 */
export function toDateTimeLocalValue(value = new Date()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Precio en dólares; por debajo de 1 $, con hasta `maxDecimals` decimales (forex, cripto baratas)
 * @param {number} value
 * @param {number} [maxDecimals]
 * @returns {string}
 */
export function formatPrice(value, maxDecimals = 4) {
  const safe = safeNumber(value);
  const decimals = Math.abs(safe) >= 1 ? Math.min(2, maxDecimals) : maxDecimals;
  return format(safe, {
    ...currencyOptions('USD', 2),
    maximumFractionDigits: Math.max(2, decimals),
  });
}

/**
 * Duración entre dos fechas en días, horas y minutos (ej: "2d 5h 30m", "45m", "0m").
 * Devuelve '-' si alguna fecha no es válida.
 * @param {*} from
 * @param {*} to
 * @returns {string}
 */
export function formatDuration(from, to) {
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '-';

  return formatDurationMinutes((end.getTime() - start.getTime()) / 60000);
}

/**
 * Formatea una duración en minutos como días, horas y minutos (ej: "2d 5h 30m", "45m", "0m").
 * @param {number} minutes
 * @returns {string}
 */
export function formatDurationMinutes(value) {
  const totalMinutes = Math.max(0, Math.floor(safeNumber(value)));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0 || parts.length === 0) parts.push(`${minutes}m`);
  return parts.join(' ');
}
