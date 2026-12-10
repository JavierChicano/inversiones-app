import { describe, expect, test } from 'bun:test';
import {
  CALENDAR_IDS,
  getEarlyClose,
  getHolidayName,
  getMarketCalendar,
  listHolidays,
  toDateKey,
} from '@/lib/utils/marketHolidays';

describe('calendarios por reglas', () => {
  test('Nueva York 2026 coincide con el calendario oficial de la NYSE', () => {
    expect(listHolidays('nyse', 2026)).toEqual([
      '2026-01-01',
      '2026-01-19',
      '2026-02-16',
      '2026-04-03',
      '2026-05-25',
      '2026-06-19',
      '2026-07-03',
      '2026-09-07',
      '2026-11-26',
      '2026-12-25',
    ]);
  });

  test('Londres: festivos bancarios de Inglaterra y Gales', () => {
    expect(listHolidays('lse', 2025)).toEqual([
      '2025-01-01',
      '2025-04-18',
      '2025-04-21',
      '2025-05-05',
      '2025-05-26',
      '2025-08-25',
      '2025-12-25',
      '2025-12-26',
    ]);
    // Boxing Day cae en sábado y pasa al lunes 28
    expect(listHolidays('lse', 2026)).toEqual([
      '2026-01-01',
      '2026-04-03',
      '2026-04-06',
      '2026-05-04',
      '2026-05-25',
      '2026-08-31',
      '2026-12-25',
      '2026-12-28',
    ]);
  });

  test('Londres traslada Navidad y Boxing Day cuando caen en fin de semana', () => {
    // 2027: sábado y domingo → lunes 27 y martes 28
    expect(getHolidayName('lse', '2027-12-27')).toBe('Navidad (traslado)');
    expect(getHolidayName('lse', '2027-12-28')).toBe('Boxing Day (traslado)');
    // 2022: Navidad en domingo → el lunes 26 sigue siendo Boxing Day y Navidad pasa al martes
    expect(getHolidayName('lse', '2022-12-26')).toBe('Boxing Day');
    expect(getHolidayName('lse', '2022-12-27')).toBe('Navidad (traslado)');
    // 2028: Año Nuevo en sábado → lunes 3
    expect(getHolidayName('lse', '2028-01-03')).toBe('Año Nuevo (traslado)');
  });

  test('Madrid sigue el calendario TARGET', () => {
    expect(listHolidays('bme', 2025)).toEqual([
      '2025-01-01',
      '2025-04-18',
      '2025-04-21',
      '2025-05-01',
      '2025-12-25',
      '2025-12-26',
    ]);
    // Los festivos nacionales que no son de mercado no cierran la bolsa
    expect(getHolidayName('bme', '2026-10-12')).toBeNull();
    expect(getHolidayName('bme', '2026-12-08')).toBeNull();
  });

  test('Fráncfort añade Nochebuena y Nochevieja', () => {
    expect(listHolidays('xetra', 2025)).toEqual([
      '2025-01-01',
      '2025-04-18',
      '2025-04-21',
      '2025-05-01',
      '2025-12-24',
      '2025-12-25',
      '2025-12-26',
      '2025-12-31',
    ]);
  });

  test('Tokio 2026: festivos nacionales, traslados, puente y cierre de fin de año', () => {
    expect(listHolidays('tse', 2026)).toEqual([
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
      '2026-01-12',
      '2026-02-11',
      '2026-02-23',
      '2026-03-20',
      '2026-04-29',
      '2026-05-03',
      '2026-05-04',
      '2026-05-05',
      '2026-05-06', // traslado del día de la Constitución, que cae en domingo
      '2026-07-20',
      '2026-08-11',
      '2026-09-21',
      '2026-09-22', // puente entre dos festivos
      '2026-09-23',
      '2026-10-12',
      '2026-11-03',
      '2026-11-23',
      '2026-12-31',
    ]);
    expect(getHolidayName('tse', '2026-09-22')).toBe('Festivo puente');
    expect(getHolidayName('tse', '2026-05-06')).toBe('Día de la Constitución (traslado)');
  });

  test('Tokio 2025: traslados de festivos en domingo y equinoccios', () => {
    const holidays = listHolidays('tse', 2025);

    expect(holidays).toContain('2025-02-24'); // cumpleaños del emperador en domingo
    expect(holidays).toContain('2025-05-06'); // día del verdor en domingo
    expect(holidays).toContain('2025-11-24'); // acción de gracias por el trabajo en domingo
    expect(holidays).toContain('2025-03-20');
    expect(holidays).toContain('2025-09-23');
    expect(holidays).not.toContain('2025-09-22');
  });

  test('divisas solo para en Navidad y Año Nuevo', () => {
    expect(listHolidays('fx', 2026)).toEqual(['2026-01-01', '2026-12-25']);
  });

  test('un día normal no es festivo en ningún calendario', () => {
    for (const calendarId of CALENDAR_IDS) {
      expect(getHolidayName(calendarId, '2026-03-11')).toBeNull();
    }
  });

  test('un calendario desconocido lanza', () => {
    expect(() => getMarketCalendar('nope', 2026)).toThrow(/desconocido/);
  });
});

describe('sesiones reducidas', () => {
  test('Nueva York cierra a las 13:00 tras Acción de Gracias y en Nochebuena', () => {
    expect(getEarlyClose('nyse', '2026-11-27')).toBe(13 * 60);
    expect(getEarlyClose('nyse', '2026-12-24')).toBe(13 * 60);
    expect(getEarlyClose('nyse', '2025-07-03')).toBe(13 * 60);
    // 2026: el 3 de julio es el festivo observado, no una sesión reducida
    expect(getEarlyClose('nyse', '2026-07-03')).toBeNull();
    // 2027: Nochebuena es el festivo observado de Navidad
    expect(getEarlyClose('nyse', '2027-12-24')).toBeNull();
    expect(getHolidayName('nyse', '2027-12-24')).toBe('Navidad');
  });

  test('Madrid y Londres acortan Nochebuena y Nochevieja; Fráncfort las cierra', () => {
    expect(getEarlyClose('bme', '2026-12-24')).toBe(14 * 60);
    expect(getEarlyClose('bme', '2026-12-31')).toBe(14 * 60);
    expect(getEarlyClose('lse', '2026-12-24')).toBe(12 * 60 + 30);
    expect(getEarlyClose('xetra', '2026-12-24')).toBeNull();
    expect(getHolidayName('xetra', '2026-12-24')).toBe('Nochebuena');
    // En fin de semana no hay sesión que acortar
    expect(getEarlyClose('bme', '2028-12-24')).toBeNull();
  });
});

describe('listas oficiales', () => {
  const official = {
    lse: {
      years: [2022],
      dates: {
        '2022-01-03': 'New Year’s Day',
        '2022-04-15': 'Good Friday',
        '2022-06-02': 'Spring bank holiday',
        '2022-06-03': 'Platinum Jubilee bank holiday',
      },
    },
    tse: { years: [2026], dates: { '2026-06-15': 'Festivo nacional' } },
  };

  test('en los años que cubre, la lista oficial sustituye a las reglas', () => {
    // El festivo de primavera de 2022 se movió al 2 de junio por el Jubileo
    expect(getHolidayName('lse', '2022-05-30')).toBe('Festivo de primavera');
    expect(getHolidayName('lse', '2022-05-30', official)).toBeNull();
    expect(getHolidayName('lse', '2022-06-03', official)).toBe('Platinum Jubilee bank holiday');
    // Cuando la regla conoce el día se usa su nombre en español
    expect(getHolidayName('lse', '2022-04-15', official)).toBe('Viernes Santo');
  });

  test('fuera de los años cubiertos siguen mandando las reglas', () => {
    expect(getHolidayName('lse', '2026-12-25', official)).toBe('Navidad');
    expect(getHolidayName('lse', '2026-03-11', official)).toBeNull();
  });

  test('los cierres propios de la bolsa no dependen de la lista', () => {
    // Tokio cierra el 31 de diciembre aunque no sea festivo nacional
    expect(getHolidayName('tse', '2026-12-31', official)).toBe('Cierre de fin de año');
    expect(getHolidayName('tse', '2026-06-15', official)).toBe('Festivo nacional');
    expect(getHolidayName('tse', '2026-11-23', official)).toBeNull();
  });

  test('una lista mal formada se ignora', () => {
    expect(getHolidayName('lse', '2026-12-25', { lse: { dates: {} } })).toBe('Navidad');
    expect(getHolidayName('lse', '2026-12-25', { lse: null })).toBe('Navidad');
  });
});

describe('toDateKey', () => {
  test('rellena con ceros', () => {
    expect(toDateKey(2026, 3, 5)).toBe('2026-03-05');
  });
});
