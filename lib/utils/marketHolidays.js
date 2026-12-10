/**
 * Calendarios de festivos de los mercados, calculados por reglas para cualquier año: no hay
 * listas que renovar cada enero.
 *
 * Cada calendario separa tres cosas:
 *  - `holidays`: festivos que siguen una regla pública (Viernes Santo, Navidad, festivos
 *    nacionales...). Para Londres y Tokio existe además una fuente oficial que publica la lista
 *    real (ver lib/services/marketHolidays.service.js): si se pasa, manda ella en los años que
 *    cubre, y así entran los festivos extraordinarios que ninguna regla puede prever.
 *  - `fixed`: cierres propios de la bolsa que no dependen de esa lista (Tokio cierra del 31 de
 *    diciembre al 3 de enero).
 *  - `earlyCloses`: días de sesión reducida, con el minuto local de cierre.
 *
 * Lo que no cubre: cierres excepcionales de Nueva York, Madrid o Fráncfort (duelo nacional,
 * temporales...), que no se anuncian en ninguna fuente abierta.
 */

const pad = (value) => String(value).padStart(2, '0');

/** 'YYYY-MM-DD' */
export function toDateKey(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** month: 1-12. Las fechas se manejan en UTC: solo interesa el día de calendario. */
const utcDate = (year, month, day) => new Date(Date.UTC(year, month - 1, day));
const keyOf = (date) => toDateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());

function addDays(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

const isWeekend = (date) => date.getUTCDay() === 0 || date.getUTCDay() === 6;

/** weekday: Domingo = 0 ... Sábado = 6 (como Date#getDay). month: 1-12 */
function nthWeekdayOfMonth(year, month, weekday, n) {
  const first = utcDate(year, month, 1);
  const offset = (weekday - first.getUTCDay() + 7) % 7;
  return utcDate(year, month, 1 + offset + (n - 1) * 7);
}

function lastWeekdayOfMonth(year, month, weekday) {
  const last = new Date(Date.UTC(year, month, 0));
  const offset = (last.getUTCDay() - weekday + 7) % 7;
  return utcDate(year, month, last.getUTCDate() - offset);
}

/** Domingo de Pascua (algoritmo de Meeus/Jones/Butcher), en UTC */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utcDate(year, month, day);
}

/** Calendario vacío al que cada mercado añade sus fechas */
function createCalendar() {
  const calendar = { holidays: new Map(), fixed: new Map(), earlyCloses: new Map() };

  return {
    calendar,
    holiday: (date, name) => calendar.holidays.set(keyOf(date), name),
    fixed: (date, name) => calendar.fixed.set(keyOf(date), name),
    /** Sesión reducida, solo si ese día hay sesión */
    earlyClose: (date, minutes) => {
      const key = keyOf(date);
      if (!isWeekend(date) && !calendar.holidays.has(key) && !calendar.fixed.has(key)) {
        calendar.earlyCloses.set(key, minutes);
      }
    },
  };
}

/** Festivos comunes a las bolsas europeas: los del calendario TARGET del BCE */
function addEuropeanHolidays(add, year) {
  const easter = easterSunday(year);

  add(utcDate(year, 1, 1), 'Año Nuevo');
  add(addDays(easter, -2), 'Viernes Santo');
  add(addDays(easter, 1), 'Lunes de Pascua');
  add(utcDate(year, 5, 1), 'Día del Trabajo');
  add(utcDate(year, 12, 25), 'Navidad');
  add(utcDate(year, 12, 26), 'San Esteban');
}

/** NYSE y Nasdaq */
function buildNyse(year) {
  const { calendar, holiday, earlyClose } = createCalendar();

  // Sábado → viernes anterior; domingo → lunes siguiente
  const observed = (date) => {
    if (date.getUTCDay() === 6) return addDays(date, -1);
    if (date.getUTCDay() === 0) return addDays(date, 1);
    return date;
  };

  // Si el 1 de enero cae en sábado, la NYSE no cierra el viernes 31 de diciembre anterior
  const newYear = utcDate(year, 1, 1);
  if (newYear.getUTCDay() !== 6) holiday(observed(newYear), 'Año Nuevo');

  holiday(nthWeekdayOfMonth(year, 1, 1, 3), 'Día de Martin Luther King');
  holiday(nthWeekdayOfMonth(year, 2, 1, 3), 'Día de los Presidentes');
  holiday(addDays(easterSunday(year), -2), 'Viernes Santo');
  holiday(lastWeekdayOfMonth(year, 5, 1), 'Memorial Day');
  holiday(observed(utcDate(year, 6, 19)), 'Juneteenth');
  holiday(observed(utcDate(year, 7, 4)), 'Día de la Independencia');
  holiday(nthWeekdayOfMonth(year, 9, 1, 1), 'Día del Trabajo');
  const thanksgiving = nthWeekdayOfMonth(year, 11, 4, 4);
  holiday(thanksgiving, 'Acción de Gracias');
  holiday(observed(utcDate(year, 12, 25)), 'Navidad');

  // Cierre a las 13:00: víspera del 4 de julio, día siguiente a Acción de Gracias y Nochebuena
  earlyClose(utcDate(year, 7, 3), 13 * 60);
  earlyClose(addDays(thanksgiving, 1), 13 * 60);
  earlyClose(utcDate(year, 12, 24), 13 * 60);

  return calendar;
}

/** Bolsa de Londres: festivos bancarios de Inglaterra y Gales */
function buildLse(year) {
  const { calendar, holiday, earlyClose } = createCalendar();
  const easter = easterSunday(year);

  holiday(addDays(easter, -2), 'Viernes Santo');
  holiday(addDays(easter, 1), 'Lunes de Pascua');
  holiday(nthWeekdayOfMonth(year, 5, 1, 1), 'Festivo de principios de mayo');
  holiday(lastWeekdayOfMonth(year, 5, 1), 'Festivo de primavera');
  holiday(lastWeekdayOfMonth(year, 8, 1), 'Festivo de verano');

  // Los de fecha fija que caen en fin de semana pasan al siguiente día laborable libre. Primero
  // se colocan los que caen entre semana: con Navidad en domingo, el lunes 26 sigue siendo
  // Boxing Day y es Navidad la que pasa al martes.
  const fixedDates = [
    [utcDate(year, 1, 1), 'Año Nuevo'],
    [utcDate(year, 12, 25), 'Navidad'],
    [utcDate(year, 12, 26), 'Boxing Day'],
  ];
  for (const [date, name] of fixedDates) {
    if (!isWeekend(date)) holiday(date, name);
  }
  for (const [date, name] of fixedDates) {
    if (!isWeekend(date)) continue;
    let substitute = addDays(date, 1);
    while (isWeekend(substitute) || calendar.holidays.has(keyOf(substitute))) substitute = addDays(substitute, 1);
    holiday(substitute, `${name} (traslado)`);
  }

  // Cierre a las 12:30 en Nochebuena y Nochevieja
  earlyClose(utcDate(year, 12, 24), 12 * 60 + 30);
  earlyClose(utcDate(year, 12, 31), 12 * 60 + 30);

  return calendar;
}

/** Xetra (Fráncfort) */
function buildXetra(year) {
  const { calendar, holiday } = createCalendar();

  addEuropeanHolidays(holiday, year);
  holiday(utcDate(year, 12, 24), 'Nochebuena');
  holiday(utcDate(year, 12, 31), 'Nochevieja');

  return calendar;
}

/** BME (Madrid) */
function buildBme(year) {
  const { calendar, holiday, earlyClose } = createCalendar();

  addEuropeanHolidays(holiday, year);
  // Sesión hasta las 14:00 en Nochebuena y Nochevieja
  earlyClose(utcDate(year, 12, 24), 14 * 60);
  earlyClose(utcDate(year, 12, 31), 14 * 60);

  return calendar;
}

/**
 * Día de los equinoccios en Japón (fórmula de uso común, válida de 1980 a 2099).
 * @returns {{ spring: number, autumn: number }} día de marzo y día de septiembre
 */
function japaneseEquinoxes(year) {
  const elapsed = year - 1980;
  const leap = Math.floor(elapsed / 4);
  return {
    spring: Math.floor(20.8431 + 0.242194 * elapsed) - leap,
    autumn: Math.floor(23.2488 + 0.242194 * elapsed) - leap,
  };
}

/** Bolsa de Tokio: festivos nacionales de Japón (ley vigente desde 2020) y cierre de fin de año */
function buildTse(year) {
  const { calendar, holiday, fixed } = createCalendar();
  const equinox = japaneseEquinoxes(year);

  const national = [
    [utcDate(year, 1, 1), 'Año Nuevo'],
    [nthWeekdayOfMonth(year, 1, 1, 2), 'Día de la mayoría de edad'],
    [utcDate(year, 2, 11), 'Día de la fundación nacional'],
    [utcDate(year, 2, 23), 'Cumpleaños del emperador'],
    [utcDate(year, 3, equinox.spring), 'Equinoccio de primavera'],
    [utcDate(year, 4, 29), 'Día de Shōwa'],
    [utcDate(year, 5, 3), 'Día de la Constitución'],
    [utcDate(year, 5, 4), 'Día del verdor'],
    [utcDate(year, 5, 5), 'Día de los niños'],
    [nthWeekdayOfMonth(year, 7, 1, 3), 'Día del mar'],
    [utcDate(year, 8, 11), 'Día de la montaña'],
    [nthWeekdayOfMonth(year, 9, 1, 3), 'Día del respeto a los mayores'],
    [utcDate(year, 9, equinox.autumn), 'Equinoccio de otoño'],
    [nthWeekdayOfMonth(year, 10, 1, 2), 'Día del deporte'],
    [utcDate(year, 11, 3), 'Día de la cultura'],
    [utcDate(year, 11, 23), 'Día de acción de gracias por el trabajo'],
  ];
  const nationalKeys = new Set(national.map(([date]) => keyOf(date)));

  for (const [date, name] of national) {
    holiday(date, name);

    // Festivo en domingo: pasa al siguiente día que no sea ya festivo
    if (date.getUTCDay() === 0) {
      let substitute = addDays(date, 1);
      while (nationalKeys.has(keyOf(substitute))) substitute = addDays(substitute, 1);
      holiday(substitute, `${name} (traslado)`);
    }
  }

  // Un día laborable encajado entre dos festivos nacionales también es festivo
  for (const [date] of national) {
    const between = addDays(date, 1);
    if (!calendar.holidays.has(keyOf(between)) && nationalKeys.has(keyOf(addDays(date, 2)))) {
      holiday(between, 'Festivo puente');
    }
  }

  fixed(utcDate(year, 1, 2), 'Cierre de Año Nuevo');
  fixed(utcDate(year, 1, 3), 'Cierre de Año Nuevo');
  fixed(utcDate(year, 12, 31), 'Cierre de fin de año');

  return calendar;
}

/** Divisas: el mercado solo para del todo en Navidad y Año Nuevo */
function buildFx(year) {
  const { calendar, holiday } = createCalendar();

  holiday(utcDate(year, 1, 1), 'Año Nuevo');
  holiday(utcDate(year, 12, 25), 'Navidad');

  return calendar;
}

const BUILDERS = { nyse: buildNyse, lse: buildLse, xetra: buildXetra, bme: buildBme, tse: buildTse, fx: buildFx };

/** Identificadores de calendario válidos */
export const CALENDAR_IDS = Object.keys(BUILDERS);

const calendarCache = new Map();

/**
 * Calendario de un mercado para un año, según las reglas.
 * @param {string} calendarId - uno de CALENDAR_IDS
 * @param {number} year
 * @returns {{ holidays: Map<string, string>, fixed: Map<string, string>, earlyCloses: Map<string, number> }}
 *   Claves 'YYYY-MM-DD'. `holidays` y `fixed` llevan el nombre del festivo; `earlyCloses`, el
 *   minuto local de cierre.
 */
export function getMarketCalendar(calendarId, year) {
  const cacheKey = `${calendarId}:${year}`;
  if (!calendarCache.has(cacheKey)) {
    const build = BUILDERS[calendarId];
    if (!build) throw new Error(`Calendario de mercado desconocido: ${calendarId}`);
    calendarCache.set(cacheKey, build(year));
  }
  return calendarCache.get(cacheKey);
}

/**
 * Lista oficial de un calendario para un año, si la fuente lo cubre.
 * @param {object|null|undefined} official - `{ [calendarId]: { years: number[], dates: { [dateKey]: string } } }`
 * @returns {{ [dateKey: string]: string }|null}
 */
function getOfficialDates(official, calendarId, year) {
  const source = official?.[calendarId];
  return source?.dates && Array.isArray(source.years) && source.years.includes(year) ? source.dates : null;
}

/**
 * Nombre del festivo que cierra un mercado en una fecha, o `null` si ese día no es festivo.
 * No mira el día de la semana: un festivo en sábado también devuelve su nombre.
 * @param {string} calendarId
 * @param {string} dateKey - 'YYYY-MM-DD', en la fecha local del mercado
 * @param {object|null} [official] - listas oficiales (ver lib/services/marketHolidays.service.js)
 * @returns {string|null}
 */
export function getHolidayName(calendarId, dateKey, official = null) {
  const year = Number(dateKey.slice(0, 4));
  const calendar = getMarketCalendar(calendarId, year);

  if (calendar.fixed.has(dateKey)) return calendar.fixed.get(dateKey);

  const officialDates = getOfficialDates(official, calendarId, year);
  if (officialDates) {
    if (!Object.hasOwn(officialDates, dateKey)) return null;
    // El nombre en español de la regla, si la regla conoce ese día; si no, el de la fuente
    return calendar.holidays.get(dateKey) ?? officialDates[dateKey] ?? 'Festivo';
  }

  return calendar.holidays.get(dateKey) ?? null;
}

/**
 * Minuto local al que cierra antes de hora un mercado en una fecha, o `null` si la sesión es normal.
 * @param {string} calendarId
 * @param {string} dateKey - 'YYYY-MM-DD'
 * @returns {number|null}
 */
export function getEarlyClose(calendarId, dateKey) {
  return getMarketCalendar(calendarId, Number(dateKey.slice(0, 4))).earlyCloses.get(dateKey) ?? null;
}

/**
 * Festivos de un año en formato 'YYYY-MM-DD', ordenados (reglas, sin listas oficiales).
 * @param {string} calendarId
 * @param {number} year
 * @returns {string[]}
 */
export function listHolidays(calendarId, year) {
  const calendar = getMarketCalendar(calendarId, year);
  return [...new Set([...calendar.holidays.keys(), ...calendar.fixed.keys()])].sort();
}
