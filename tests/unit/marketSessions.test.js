import { describe, expect, test } from 'bun:test';
import {
  DAY_MS,
  DIAL_MARKETS,
  MARKETS,
  MARKET_IDS,
  formatCountdown,
  getMarketState,
  getOpenIntervals,
  getZonedParts,
  selectMarkets,
  zonedTimeToInstant,
} from '@/lib/utils/marketSessions';

const market = (id) => MARKETS.find((item) => item.id === id);
const utc = (...args) => Date.UTC(...args);
const HOUR_MS = 3_600_000;

describe('catálogo', () => {
  test('cada mercado tiene id único y, salvo cripto, calendario y zona horaria', () => {
    expect(new Set(MARKET_IDS).size).toBe(MARKETS.length);
    for (const item of MARKETS) {
      if (item.alwaysOpen) continue;
      expect(item.calendar).toBeTruthy();
      expect(item.timeZone).toBeTruthy();
    }
  });

  test('el reloj de la página de inicio usa cinco mercados del catálogo', () => {
    expect(DIAL_MARKETS.map((item) => item.id)).toEqual(['tokyo', 'madrid', 'newyork', 'fx', 'crypto']);
  });

  test('selectMarkets respeta el orden del catálogo y descarta ids desconocidos', () => {
    expect(selectMarkets(null)).toBe(MARKETS);
    expect(selectMarkets(undefined)).toBe(MARKETS);
    expect(selectMarkets([])).toEqual([]);
    expect(selectMarkets(['newyork', 'nope', 'tokyo']).map((item) => item.id)).toEqual(['tokyo', 'newyork']);
  });
});

describe('zonedTimeToInstant', () => {
  test('aplica el desfase de invierno y de verano', () => {
    // Nueva York: EST (UTC-5) en diciembre, EDT (UTC-4) en julio
    expect(zonedTimeToInstant(2026, 12, 10, 9 * 60 + 30, 'America/New_York')).toBe(utc(2026, 11, 10, 14, 30));
    expect(zonedTimeToInstant(2026, 7, 1, 9 * 60 + 30, 'America/New_York')).toBe(utc(2026, 6, 1, 13, 30));
    // Tokio no cambia la hora
    expect(zonedTimeToInstant(2026, 7, 1, 9 * 60, 'Asia/Tokyo')).toBe(utc(2026, 6, 1, 0, 0));
  });

  test('acierta el mismo día del cambio de hora', () => {
    // Madrid pasa a UTC+2 el 29 de marzo de 2026 a las 02:00
    expect(zonedTimeToInstant(2026, 3, 29, 9 * 60, 'Europe/Madrid')).toBe(utc(2026, 2, 29, 7, 0));
    expect(zonedTimeToInstant(2026, 3, 28, 9 * 60, 'Europe/Madrid')).toBe(utc(2026, 2, 28, 8, 0));
  });

  test('admite 1440 minutos como la medianoche siguiente', () => {
    expect(zonedTimeToInstant(2026, 12, 10, 1440, 'America/New_York')).toBe(
      zonedTimeToInstant(2026, 12, 11, 0, 'America/New_York')
    );
  });
});

describe('getZonedParts', () => {
  test('descompone un instante en la zona indicada', () => {
    expect(getZonedParts(utc(2026, 11, 10, 14, 30), 'America/New_York')).toEqual({
      year: 2026,
      month: 12,
      day: 10,
      weekday: 4,
      minutes: 9 * 60 + 30,
    });
    // Medianoche local: minuto 0 del día siguiente
    expect(getZonedParts(utc(2026, 11, 10, 15, 0), 'Asia/Tokyo')).toMatchObject({ day: 11, weekday: 5, minutes: 0 });
  });
});

describe('getMarketState', () => {
  test('Nueva York abierto un jueves a media sesión', () => {
    const at = utc(2026, 11, 10, 15, 0);
    const state = getMarketState(market('newyork'), at);

    expect(state.isOpen).toBe(true);
    expect(state.changesAt).toBe(utc(2026, 11, 10, 21, 0));
    expect(state.session).toEqual([utc(2026, 11, 10, 14, 30), utc(2026, 11, 10, 21, 0)]);
    // Lo que queda de hoy y el tramo de mañana anterior a esta misma hora
    expect(state.next24h).toEqual([
      [at, utc(2026, 11, 10, 21, 0)],
      [utc(2026, 11, 11, 14, 30), utc(2026, 11, 11, 15, 0)],
    ]);
    expect(state.holiday).toBeNull();
    expect(state.earlyClose).toBe(false);
  });

  test('el cierre es exclusivo y la apertura inclusiva', () => {
    expect(getMarketState(market('newyork'), utc(2026, 11, 10, 14, 30)).isOpen).toBe(true);
    expect(getMarketState(market('newyork'), utc(2026, 11, 10, 14, 29)).isOpen).toBe(false);
    expect(getMarketState(market('newyork'), utc(2026, 11, 10, 21, 0)).isOpen).toBe(false);
  });

  test('Madrid, Fráncfort y Londres abren y cierran a la vez un día normal', () => {
    const states = ['madrid', 'frankfurt', 'london'].map((id) => getMarketState(market(id), utc(2026, 11, 10, 12, 0)));

    for (const state of states) {
      expect(state.isOpen).toBe(true);
      expect(state.session).toEqual([utc(2026, 11, 10, 8, 0), utc(2026, 11, 10, 16, 30)]);
    }
  });

  test('con el cambio de hora desfasado, Nueva York abre una hora antes en UTC', () => {
    // EE. UU. adelanta el reloj el 8 de marzo de 2026; Europa, el 29
    const state = getMarketState(market('newyork'), utc(2026, 2, 16, 13, 0));

    expect(state.isOpen).toBe(false);
    expect(state.changesAt).toBe(utc(2026, 2, 16, 13, 30));
  });

  test('Tokio cierra durante la pausa de mediodía', () => {
    // 12:00 en Tokio
    const lunch = getMarketState(market('tokyo'), utc(2026, 11, 10, 3, 0));
    expect(lunch.isOpen).toBe(false);
    expect(lunch.changesAt).toBe(utc(2026, 11, 10, 3, 30));

    // 10:00 en Tokio: cierra a las 11:30
    const morning = getMarketState(market('tokyo'), utc(2026, 11, 10, 1, 0));
    expect(morning.isOpen).toBe(true);
    expect(morning.changesAt).toBe(utc(2026, 11, 10, 2, 30));
  });

  test('en fin de semana solo está abierto cripto', () => {
    // Sábado 12 de diciembre de 2026
    const at = utc(2026, 11, 12, 12, 0);
    const open = MARKETS.filter((item) => getMarketState(item, at).isOpen).map((item) => item.id);

    expect(open).toEqual(['crypto']);
    // Un sábado no es festivo: simplemente no hay sesión
    expect(getMarketState(market('madrid'), at).holiday).toBeNull();
  });

  test('divisas es una sesión continua del domingo al viernes', () => {
    // Abre el domingo a las 17:00 de Nueva York
    const saturday = getMarketState(market('fx'), utc(2026, 11, 12, 12, 0));
    expect(saturday.isOpen).toBe(false);
    expect(saturday.changesAt).toBe(utc(2026, 11, 13, 22, 0));

    // Un miércoles no cierra hasta el viernes a las 17:00 de Nueva York
    const at = utc(2026, 11, 9, 12, 0);
    const wednesday = getMarketState(market('fx'), at);
    expect(wednesday.isOpen).toBe(true);
    expect(wednesday.changesAt).toBe(utc(2026, 11, 11, 22, 0));
    expect(wednesday.next24h).toEqual([[at, at + DAY_MS]]);
    // El inicio de la sesión en curso se recorta a 24 horas atrás
    expect(wednesday.session).toEqual([at - DAY_MS, utc(2026, 11, 11, 22, 0)]);
  });

  test('cripto no cierra nunca', () => {
    const at = utc(2026, 11, 12, 12, 0);

    expect(getMarketState(market('crypto'), at)).toEqual({
      isOpen: true,
      changesAt: null,
      session: null,
      next24h: [[at, at + DAY_MS]],
      preview: [],
      holiday: null,
      earlyClose: false,
    });
  });
});

describe('festivos', () => {
  // Viernes 25 de diciembre de 2026
  const christmas = utc(2026, 11, 25, 15, 0);

  test('en Navidad cierran todas las bolsas y divisas', () => {
    for (const id of ['madrid', 'frankfurt', 'london', 'newyork', 'fx']) {
      const state = getMarketState(market(id), christmas);
      expect(state.isOpen).toBe(false);
      expect(state.holiday).toBe('Navidad');
    }
    // En Tokio ya es sábado 26
    expect(getMarketState(market('crypto'), christmas).isOpen).toBe(true);
  });

  test('Nueva York salta el festivo hasta el lunes y adelanta esa sesión', () => {
    const state = getMarketState(market('newyork'), christmas);

    expect(state.changesAt).toBe(utc(2026, 11, 28, 14, 30));
    expect(state.next24h).toEqual([]);
    expect(state.preview).toEqual([[utc(2026, 11, 28, 14, 30), utc(2026, 11, 28, 21, 0)]]);
  });

  test('con sesión en las próximas 24 horas no hay adelanto', () => {
    expect(getMarketState(market('newyork'), utc(2026, 11, 10, 22, 0)).preview).toEqual([]);
  });

  test('el adelanto de Tokio incluye los dos tramos de la jornada', () => {
    // Sábado: la siguiente jornada es la del lunes
    const state = getMarketState(market('tokyo'), utc(2026, 11, 12, 12, 0));

    expect(state.preview).toEqual([
      [utc(2026, 11, 14, 0, 0), utc(2026, 11, 14, 2, 30)],
      [utc(2026, 11, 14, 3, 30), utc(2026, 11, 14, 6, 30)],
    ]);
  });

  test('cada plaza europea tiene sus propios festivos', () => {
    // Lunes 28 de diciembre de 2026: en Londres es el traslado de Boxing Day
    const monday = utc(2026, 11, 28, 12, 0);
    expect(getMarketState(market('london'), monday)).toMatchObject({ isOpen: false, holiday: 'Boxing Day (traslado)' });
    expect(getMarketState(market('madrid'), monday)).toMatchObject({ isOpen: true, holiday: null });

    // Lunes 31 de agosto de 2026: festivo bancario de verano, solo en Londres
    const summer = utc(2026, 7, 31, 12, 0);
    expect(getMarketState(market('london'), summer).isOpen).toBe(false);
    expect(getMarketState(market('frankfurt'), summer).isOpen).toBe(true);
  });

  test('Tokio cierra en sus festivos nacionales', () => {
    // Martes 22 de septiembre de 2026, 10:00 en Tokio: festivo puente
    const state = getMarketState(market('tokyo'), utc(2026, 8, 22, 1, 0));

    expect(state).toMatchObject({ isOpen: false, holiday: 'Festivo puente' });
    // Reabre el jueves 24 a las 09:00 de Tokio
    expect(state.changesAt).toBe(utc(2026, 8, 24, 0, 0));
  });

  test('divisas para el día de Navidad de Nueva York y reabre el domingo', () => {
    const state = getMarketState(market('fx'), christmas);

    expect(state.isOpen).toBe(false);
    expect(state.changesAt).toBe(utc(2026, 11, 27, 22, 0));
    // El jueves 24 sigue abierto hasta la medianoche de Nueva York
    expect(getMarketState(market('fx'), utc(2026, 11, 24, 15, 0)).changesAt).toBe(utc(2026, 11, 25, 5, 0));
  });
});

describe('sesiones reducidas', () => {
  // Jueves 24 de diciembre de 2026
  test('Nueva York cierra a las 13:00 en Nochebuena', () => {
    const state = getMarketState(market('newyork'), utc(2026, 11, 24, 15, 0));

    expect(state).toMatchObject({ isOpen: true, earlyClose: true, holiday: null });
    expect(state.changesAt).toBe(utc(2026, 11, 24, 18, 0));
    expect(getMarketState(market('newyork'), utc(2026, 11, 24, 18, 0)).isOpen).toBe(false);
  });

  test('Madrid cierra a las 14:00, Londres a las 12:30 y Fráncfort no abre', () => {
    const at = utc(2026, 11, 24, 10, 0);

    expect(getMarketState(market('madrid'), at).changesAt).toBe(utc(2026, 11, 24, 13, 0));
    expect(getMarketState(market('london'), at).changesAt).toBe(utc(2026, 11, 24, 12, 30));
    expect(getMarketState(market('frankfurt'), at)).toMatchObject({ isOpen: false, holiday: 'Nochebuena' });
  });
});

describe('listas oficiales de festivos', () => {
  test('un festivo extraordinario de la lista cierra el mercado', () => {
    // Lunes 15 de junio de 2026, día normal según las reglas
    const at = utc(2026, 5, 15, 12, 0);
    const official = { lse: { years: [2026], dates: { '2026-06-15': 'Extra bank holiday' } } };

    expect(getMarketState(market('london'), at).isOpen).toBe(true);
    expect(getMarketState(market('london'), at, official)).toMatchObject({
      isOpen: false,
      holiday: 'Extra bank holiday',
    });
    // No afecta a otros calendarios
    expect(getMarketState(market('madrid'), at, official).isOpen).toBe(true);
  });
});

describe('getOpenIntervals', () => {
  test('recorta los tramos a la ventana pedida', () => {
    const from = utc(2026, 11, 10, 16, 0);
    const to = from + 2 * HOUR_MS;

    // Madrid cierra a las 17:30 (16:30 UTC)
    expect(getOpenIntervals(market('madrid'), from, to)).toEqual([[from, utc(2026, 11, 10, 16, 30)]]);
  });

  test('una ventana vacía o invertida no tiene tramos', () => {
    const at = utc(2026, 11, 10, 16, 0);

    expect(getOpenIntervals(market('madrid'), at, at)).toEqual([]);
    expect(getOpenIntervals(market('crypto'), at, at - HOUR_MS)).toEqual([]);
  });

  test('une los días consecutivos de divisas en un solo tramo', () => {
    const from = utc(2026, 11, 7, 0, 0);
    const to = utc(2026, 11, 10, 0, 0);

    expect(getOpenIntervals(market('fx'), from, to)).toEqual([[from, to]]);
  });
});

describe('formatCountdown', () => {
  test('elige la unidad según la distancia', () => {
    expect(formatCountdown(0)).toBe('menos de 1 min');
    expect(formatCountdown(59_000)).toBe('menos de 1 min');
    expect(formatCountdown(45 * 60_000)).toBe('45 min');
    expect(formatCountdown(2 * HOUR_MS)).toBe('2 h');
    expect(formatCountdown(2 * HOUR_MS + 5 * 60_000)).toBe('2 h 5 min');
    expect(formatCountdown(3 * DAY_MS)).toBe('3 d');
    expect(formatCountdown(3 * DAY_MS + 4 * HOUR_MS + 59 * 60_000)).toBe('3 d 4 h');
  });

  test('trata los valores negativos o no numéricos como cero', () => {
    expect(formatCountdown(-5000)).toBe('menos de 1 min');
    expect(formatCountdown(undefined)).toBe('menos de 1 min');
  });
});
