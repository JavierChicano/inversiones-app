/**
 * Calendario de una ronda: una semana de bolsa de EE. UU.
 *
 * La ronda se identifica por su lunes ('YYYY-MM-DD', fecha de Nueva York). Se entra en la apertura
 * de la primera sesión de la semana y se sale en el cierre de la última, así que una semana con
 * festivo el lunes o el viernes sigue valiendo: cuentan los días que sí hay bolsa.
 *
 *  - Hasta la apertura de la primera sesión (`lockAt`) se pueden importar respuestas.
 *  - De ahí al cierre de la última (`closeAt`) la ronda está en curso y no se toca.
 *  - Tras el cierre se abre la ventana de la semana siguiente.
 */

import { getEarlyClose, getHolidayName, toDateKey } from '../utils/marketHolidays.js';
import { getZonedParts, zonedTimeToInstant } from '../utils/marketSessions.js';

const NY_TIME_ZONE = 'America/New_York';
const CALENDAR = 'nyse';
const OPEN_MINUTES = 9 * 60 + 30;
const CLOSE_MINUTES = 16 * 60;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function parseKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return { year, month, day };
}

/** Suma días a una fecha 'YYYY-MM-DD' */
export function addDays(dateKey, days) {
  const { year, month, day } = parseKey(dateKey);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return toDateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Lunes de la semana a la que pertenece una fecha (el domingo cuenta como final de su semana) */
export function mondayOf(dateKey) {
  const { year, month, day } = parseKey(dateKey);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return addDays(dateKey, -((weekday + 6) % 7));
}

function nyInstant(dateKey, minutes) {
  const { year, month, day } = parseKey(dateKey);
  return zonedTimeToInstant(year, month, day, minutes, NY_TIME_ZONE);
}

/**
 * Apertura y cierre de una sesión de bolsa, en ms. El cierre tiene en cuenta las medias sesiones.
 * @param {string} dateKey - 'YYYY-MM-DD', fecha de Nueva York
 * @returns {{ openAt: number, closeAt: number }}
 */
export function sessionBounds(dateKey) {
  return { openAt: nyInstant(dateKey, OPEN_MINUTES), closeAt: nyInstant(dateKey, getEarlyClose(CALENDAR, dateKey) ?? CLOSE_MINUTES) };
}

/**
 * Semana de bolsa que empieza en un lunes.
 * @param {string} weekStart - lunes, 'YYYY-MM-DD'
 * @returns {{ weekStart: string, sessions: string[], firstSession: string, lastSession: string,
 *   lockAt: number, closeAt: number }|null} `null` si no es un lunes válido o la semana no tiene sesiones
 */
export function getWeek(weekStart) {
  if (typeof weekStart !== 'string' || !DATE_KEY.test(weekStart) || mondayOf(weekStart) !== weekStart) return null;

  const sessions = [0, 1, 2, 3, 4]
    .map((offset) => addDays(weekStart, offset))
    .filter((dateKey) => getHolidayName(CALENDAR, dateKey) === null);
  if (sessions.length === 0) return null;

  const firstSession = sessions[0];
  const lastSession = sessions[sessions.length - 1];

  return {
    weekStart,
    sessions,
    firstSession,
    lastSession,
    lockAt: nyInstant(firstSession, OPEN_MINUTES),
    closeAt: nyInstant(lastSession, getEarlyClose(CALENDAR, lastSession) ?? CLOSE_MINUTES),
  };
}

/**
 * En qué punto del calendario se está: con la ventana de una semana abierta (`open`) o con una
 * semana en curso (`running`). Siempre es una de las dos.
 * @param {number} now - ms desde epoch
 * @returns {{ type: 'open'|'running', week: NonNullable<ReturnType<typeof getWeek>> }}
 */
export function getPhase(now) {
  const parts = getZonedParts(now, NY_TIME_ZONE);
  let weekStart = mondayOf(toDateKey(parts.year, parts.month, parts.day));

  // Dos vueltas bastan salvo que una semana entera sea festiva, que no pasa; el tope es por seguridad
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const week = getWeek(weekStart);
    if (week) {
      if (now < week.lockAt) return { type: 'open', week };
      if (now < week.closeAt) return { type: 'running', week };
    }
    weekStart = addDays(weekStart, 7);
  }

  throw new Error('No se pudo determinar la semana de bolsa');
}
