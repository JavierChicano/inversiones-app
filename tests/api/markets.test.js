import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { GET as getHolidays } from '@/app/api/markets/holidays/route';
import { resetOfficialHolidaysCache } from '@/lib/services/marketHolidays.service';
import { installFetchMock } from '../helpers/fetchMock.js';
import { readJson } from '../helpers/http.js';

// Las fuentes solo se aceptan para años recientes: el año de los datos sigue al reloj
const YEAR = new Date().getUTCFullYear();

const ukJson = JSON.stringify({
  'england-and-wales': {
    events: [
      `${YEAR}-01-01`,
      `${YEAR}-04-03`,
      `${YEAR}-04-06`,
      `${YEAR}-05-04`,
      `${YEAR}-05-25`,
      `${YEAR}-08-31`,
      `${YEAR}-12-25`,
      `${YEAR}-12-28`,
    ].map((date) => ({ title: 'Bank holiday', date })),
  },
});

const japanCsv = [
  '1/1', '1/12', '2/11', '2/23', '3/20', '4/29', '5/3', '5/4', '5/5', '7/20', '8/11', '9/21', '9/23',
  '10/12', '11/3', '11/23',
]
  .map((day) => `${YEAR}/${day},x`)
  .join('\n');

let fetchMock;
beforeEach(resetOfficialHolidaysCache);
afterEach(() => fetchMock?.restore());

describe('GET /api/markets/holidays', () => {
  test('devuelve las listas oficiales y deja que la CDN las cachee', async () => {
    fetchMock = installFetchMock([
      { match: /gov\.uk/, response: ukJson },
      { match: /cao\.go\.jp/, response: japanCsv },
    ]);

    const response = await getHolidays();
    const { status, json } = await readJson(response);

    expect(status).toBe(200);
    expect(json.calendars.lse.years).toEqual([YEAR]);
    expect(json.calendars.lse.dates[`${YEAR}-12-28`]).toBe('Bank holiday');
    expect(json.calendars.tse.years).toEqual([YEAR]);
    expect(typeof json.updatedAt).toBe('string');
    expect(response.headers.get('cache-control')).toContain('s-maxage=43200');
  });

  test('con las fuentes caídas responde igualmente, sin listas y con caché corta', async () => {
    fetchMock = installFetchMock([
      { match: /gov\.uk/, error: new Error('sin red') },
      { match: /cao\.go\.jp/, status: 500, response: 'error' },
    ]);

    const response = await getHolidays();
    const { status, json } = await readJson(response);

    expect(status).toBe(200);
    expect(json.calendars).toEqual({ lse: null, tse: null });
    expect(response.headers.get('cache-control')).toContain('s-maxage=600');
  });
});
