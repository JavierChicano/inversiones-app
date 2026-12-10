/**
 * Listas oficiales de festivos para los calendarios que tienen una fuente pública y estable.
 *
 * Los festivos de todas las bolsas se calculan por reglas (lib/utils/marketHolidays.js), pero
 * los de Londres y Tokio dependen de festivos nacionales que un gobierno puede añadir o mover
 * (un jubileo, una coronación, unos Juegos Olímpicos). Estas dos fuentes publican la lista
 * real, así que en los años que cubren sustituyen a las reglas:
 *
 *  - Londres (`lse`): festivos bancarios de Inglaterra y Gales, de GOV.UK.
 *  - Tokio (`tse`): festivos nacionales de Japón, de la Oficina del Gabinete.
 *
 * Nueva York, Madrid y Fráncfort no tienen una fuente abierta equivalente: van solo por reglas.
 * Si una fuente falla o devuelve algo que no cuadra, ese calendario se queda con sus reglas.
 */

const UK_BANK_HOLIDAYS_URL = 'https://www.gov.uk/bank-holidays.json';
const JAPAN_HOLIDAYS_URL = 'https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv';

const REQUEST_TIMEOUT_MS = 8000;
const SUCCESS_TTL_MS = 12 * 60 * 60 * 1000;
const FAILURE_TTL_MS = 10 * 60 * 1000;

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Festivos bancarios de Inglaterra y Gales a partir del JSON de GOV.UK.
 * @param {string} text
 * @returns {{ [dateKey: string]: string }} título (en inglés) por fecha
 */
export function parseUkBankHolidays(text) {
  const events = JSON.parse(text)?.['england-and-wales']?.events;
  if (!Array.isArray(events)) throw new Error('Formato inesperado en los festivos del Reino Unido');

  const dates = {};
  for (const event of events) {
    if (typeof event?.date === 'string' && DATE_KEY_REGEX.test(event.date)) {
      dates[event.date] = typeof event.title === 'string' && event.title.trim() ? event.title.trim() : 'Bank holiday';
    }
  }
  return dates;
}

/**
 * Festivos nacionales de Japón a partir del CSV de la Oficina del Gabinete ('2026/1/1,元日').
 * Solo se lee la fecha: el nombre viene en Shift-JIS y, cuando la regla conoce el día, se
 * muestra el suyo en español.
 * @param {string} text
 * @returns {{ [dateKey: string]: string }}
 */
export function parseJapanHolidays(text) {
  const dates = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^(\d{4})\/(\d{1,2})\/(\d{1,2}),/.exec(line);
    if (match) {
      dates[`${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`] = 'Festivo nacional';
    }
  }
  return dates;
}

/**
 * Se queda con los años recientes y solo con los que traen un número de festivos verosímil:
 * un año a medias o una respuesta truncada no debe sustituir a las reglas.
 * @param {{ [dateKey: string]: string }} dates
 * @param {{ fromYear: number, min: number, max: number }} limits
 * @returns {{ years: number[], dates: { [dateKey: string]: string } }|null}
 */
export function toOfficialCalendar(dates, { fromYear, min, max }) {
  const byYear = new Map();
  for (const dateKey of Object.keys(dates)) {
    const year = Number(dateKey.slice(0, 4));
    if (year < fromYear) continue;
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(dateKey);
  }

  const years = [];
  const kept = {};
  for (const [year, keys] of [...byYear].sort((a, b) => a[0] - b[0])) {
    if (keys.length < min || keys.length > max) continue;
    years.push(year);
    for (const dateKey of keys.sort()) kept[dateKey] = dates[dateKey];
  }

  return years.length > 0 ? { years, dates: kept } : null;
}

const SOURCES = [
  { calendar: 'lse', url: UK_BANK_HOLIDAYS_URL, parse: parseUkBankHolidays, min: 7, max: 12 },
  { calendar: 'tse', url: JAPAN_HOLIDAYS_URL, parse: parseJapanHolidays, min: 14, max: 22 },
];

async function fetchSource(source, fromYear) {
  try {
    const response = await fetch(source.url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    return toOfficialCalendar(source.parse(await response.text()), { fromYear, min: source.min, max: source.max });
  } catch (error) {
    console.error(`No se pudieron leer los festivos oficiales (${source.calendar}):`, error.message);
    return null;
  }
}

/**
 * Descarga las listas oficiales. Nunca lanza: el calendario cuya fuente falla vuelve como `null`.
 * @param {{ now?: Date }} [options]
 * @returns {Promise<{ lse: object|null, tse: object|null }>}
 *   Cada calendario: `{ years: number[], dates: { [dateKey]: string } }`
 */
export async function fetchOfficialHolidays({ now = new Date() } = {}) {
  // El año anterior también: junto al 1 de enero se consultan días de diciembre
  const fromYear = now.getUTCFullYear() - 1;
  const calendars = await Promise.all(SOURCES.map((source) => fetchSource(source, fromYear)));

  return Object.fromEntries(SOURCES.map((source, index) => [source.calendar, calendars[index]]));
}

let cache = null;
let pending = null;

/**
 * Listas oficiales con caché en memoria: 12 horas si llegaron todas, 10 minutos si alguna
 * falló (para reintentar pronto sin martillear la fuente).
 * @param {{ now?: Date }} [options]
 * @returns {Promise<{ calendars: object, complete: boolean, updatedAt: string }>}
 */
export async function getOfficialHolidays({ now = new Date() } = {}) {
  if (cache && cache.expiresAt > now.getTime()) return cache.value;

  pending ??= fetchOfficialHolidays({ now })
    .then((calendars) => {
      const complete = Object.values(calendars).every(Boolean);
      const value = { calendars, complete, updatedAt: now.toISOString() };
      cache = { value, expiresAt: now.getTime() + (complete ? SUCCESS_TTL_MS : FAILURE_TTL_MS) };
      return value;
    })
    .finally(() => {
      pending = null;
    });

  return pending;
}

/** Vacía la caché en memoria (para los tests) */
export function resetOfficialHolidaysCache() {
  cache = null;
  pending = null;
}
