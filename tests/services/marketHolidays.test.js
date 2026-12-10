import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  fetchOfficialHolidays,
  getOfficialHolidays,
  parseJapanHolidays,
  parseUkBankHolidays,
  resetOfficialHolidaysCache,
  toOfficialCalendar,
} from '@/lib/services/marketHolidays.service';
import { installFetchMock } from '../helpers/fetchMock.js';

const NOW = new Date('2026-12-10T12:00:00Z');

const UK_2026 = [
  ['2026-01-01', 'New Year’s Day'],
  ['2026-04-03', 'Good Friday'],
  ['2026-04-06', 'Easter Monday'],
  ['2026-05-04', 'Early May bank holiday'],
  ['2026-05-25', 'Spring bank holiday'],
  ['2026-08-31', 'Summer bank holiday'],
  ['2026-12-25', 'Christmas Day'],
  ['2026-12-28', 'Boxing Day'],
];

const ukJson = (events) =>
  JSON.stringify({
    'england-and-wales': {
      division: 'england-and-wales',
      events: events.map(([date, title]) => ({ title, date, notes: '', bunting: true })),
    },
    scotland: { division: 'scotland', events: [{ title: 'St Andrew’s Day', date: '2026-11-30' }] },
  });

const JAPAN_2026 = [
  '2026/1/1', '2026/1/12', '2026/2/11', '2026/2/23', '2026/3/20', '2026/4/29', '2026/5/3', '2026/5/4',
  '2026/5/5', '2026/5/6', '2026/7/20', '2026/8/11', '2026/9/21', '2026/9/22', '2026/9/23', '2026/10/12',
  '2026/11/3', '2026/11/23',
];

// Cabecera y nombres ilegibles (el original va en Shift-JIS) y saltos de línea de Windows
const japanCsv = (dates) => ['?????,?????', ...dates.map((date) => `${date},??`), ''].join('\r\n');

const ukRoute = (response, extra = {}) => ({ match: /gov\.uk\/bank-holidays/, response, ...extra });
const japanRoute = (response, extra = {}) => ({ match: /cao\.go\.jp/, response, ...extra });

let fetchMock;
beforeEach(resetOfficialHolidaysCache);
afterEach(() => fetchMock?.restore());

describe('parseUkBankHolidays', () => {
  test('lee solo Inglaterra y Gales', () => {
    const dates = parseUkBankHolidays(ukJson(UK_2026));

    expect(Object.keys(dates)).toHaveLength(8);
    expect(dates['2026-12-28']).toBe('Boxing Day');
    expect(dates['2026-11-30']).toBeUndefined();
  });

  test('descarta eventos sin fecha válida y rechaza un formato inesperado', () => {
    expect(parseUkBankHolidays(ukJson([['2026-01-01', ''], ['mañana', 'X'], [null, 'Y']]))).toEqual({
      '2026-01-01': 'Bank holiday',
    });
    expect(() => parseUkBankHolidays('{"scotland":{}}')).toThrow(/Formato inesperado/);
    expect(() => parseUkBankHolidays('<html>')).toThrow();
  });
});

describe('parseJapanHolidays', () => {
  test('lee las fechas y las normaliza a YYYY-MM-DD', () => {
    const dates = parseJapanHolidays(japanCsv(['2026/1/1', '2026/11/23']));

    expect(dates).toEqual({ '2026-01-01': 'Festivo nacional', '2026-11-23': 'Festivo nacional' });
  });

  test('ignora las líneas que no empiezan por una fecha', () => {
    expect(parseJapanHolidays('<html>\nerror 503\n')).toEqual({});
  });
});

describe('toOfficialCalendar', () => {
  const limits = { fromYear: 2025, min: 7, max: 12 };

  test('conserva los años recientes con un número verosímil de festivos', () => {
    const dates = Object.fromEntries([
      ...UK_2026,
      ['2020-12-25', 'Christmas Day'], // año antiguo
      ['2027-01-01', 'New Year’s Day'], // año a medias
      ['2027-03-26', 'Good Friday'],
    ]);
    const calendar = toOfficialCalendar(dates, limits);

    expect(calendar.years).toEqual([2026]);
    expect(Object.keys(calendar.dates)).toEqual(UK_2026.map(([date]) => date));
  });

  test('sin ningún año utilizable devuelve null', () => {
    expect(toOfficialCalendar({}, limits)).toBeNull();
    expect(toOfficialCalendar({ '2026-01-01': 'X' }, limits)).toBeNull();
  });
});

describe('fetchOfficialHolidays', () => {
  test('devuelve Londres y Tokio con los años que cubre cada fuente', async () => {
    fetchMock = installFetchMock([ukRoute(ukJson(UK_2026)), japanRoute(japanCsv(JAPAN_2026))]);

    const calendars = await fetchOfficialHolidays({ now: NOW });

    expect(calendars.lse.years).toEqual([2026]);
    expect(calendars.lse.dates['2026-08-31']).toBe('Summer bank holiday');
    expect(calendars.tse.years).toEqual([2026]);
    expect(Object.keys(calendars.tse.dates)).toHaveLength(18);
    expect(calendars.tse.dates['2026-09-22']).toBe('Festivo nacional');
    expect(fetchMock.calls).toHaveLength(2);
  });

  test('una fuente caída deja ese calendario en null y no afecta a la otra', async () => {
    fetchMock = installFetchMock([
      ukRoute(ukJson(UK_2026)),
      japanRoute(null, { error: new Error('timeout') }),
    ]);

    const calendars = await fetchOfficialHolidays({ now: NOW });

    expect(calendars.lse.years).toEqual([2026]);
    expect(calendars.tse).toBeNull();
  });

  test('una respuesta de error o ilegible se descarta', async () => {
    fetchMock = installFetchMock([
      ukRoute('{"error":"down"}', { status: 503 }),
      japanRoute('<html>Service unavailable</html>'),
    ]);

    expect(await fetchOfficialHolidays({ now: NOW })).toEqual({ lse: null, tse: null });
  });
});

describe('getOfficialHolidays', () => {
  test('con todas las fuentes, no se vuelve a pedir durante 12 horas', async () => {
    fetchMock = installFetchMock([ukRoute(ukJson(UK_2026)), japanRoute(japanCsv(JAPAN_2026))]);

    const first = await getOfficialHolidays({ now: NOW });
    const later = await getOfficialHolidays({ now: new Date(NOW.getTime() + 11 * 3_600_000) });

    expect(first.complete).toBe(true);
    expect(later).toBe(first);
    expect(fetchMock.calls).toHaveLength(2);

    await getOfficialHolidays({ now: new Date(NOW.getTime() + 13 * 3_600_000) });
    expect(fetchMock.calls).toHaveLength(4);
  });

  test('si falla alguna, se reintenta a los 10 minutos', async () => {
    fetchMock = installFetchMock([ukRoute(ukJson(UK_2026)), japanRoute(null, { error: new Error('timeout') })]);

    const first = await getOfficialHolidays({ now: NOW });
    expect(first.complete).toBe(false);

    await getOfficialHolidays({ now: new Date(NOW.getTime() + 5 * 60_000) });
    expect(fetchMock.calls).toHaveLength(2);

    await getOfficialHolidays({ now: new Date(NOW.getTime() + 11 * 60_000) });
    expect(fetchMock.calls).toHaveLength(4);
  });

  test('dos llamadas simultáneas comparten una sola descarga', async () => {
    fetchMock = installFetchMock([ukRoute(ukJson(UK_2026)), japanRoute(japanCsv(JAPAN_2026))]);

    const [a, b] = await Promise.all([getOfficialHolidays({ now: NOW }), getOfficialHolidays({ now: NOW })]);

    expect(a).toBe(b);
    expect(fetchMock.calls).toHaveLength(2);
  });
});
