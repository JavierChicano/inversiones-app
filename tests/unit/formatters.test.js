import { describe, expect, test } from 'bun:test';
import {
  formatCurrency,
  formatDate,
  formatDuration,
  formatDurationMinutes,
  formatHoldingTime,
  formatHoldingTimeLong,
  formatMonthYear,
  formatNumber,
  formatPercent,
  formatPrice,
  formatQuantity,
  formatRate,
  formatReportPeriod,
  formatSignedCurrency,
  formatSignedPercent,
  formatSignedQuantity,
  formatUsd,
} from '@/lib/utils/formatters';

// Intl puede usar espacios no separables; normalizamos para comparar
const norm = (s) => s.replace(/ | /g, ' ');

describe('formatHoldingTime', () => {
  test('días, meses y años', () => {
    expect(formatHoldingTime(0)).toBe('0d');
    expect(formatHoldingTime(15)).toBe('15d');
    expect(formatHoldingTime(30)).toBe('1m');
    expect(formatHoldingTime(45)).toBe('1m 15d');
    expect(formatHoldingTime(365)).toBe('1a');
    expect(formatHoldingTime(400)).toBe('1a 1m');
  });

  test('valores inválidos o negativos se tratan como 0', () => {
    expect(formatHoldingTime(-5)).toBe('0d');
    expect(formatHoldingTime(NaN)).toBe('0d');
    expect(formatHoldingTime(undefined)).toBe('0d');
  });
});

describe('formatHoldingTimeLong', () => {
  test('singular y plural', () => {
    expect(formatHoldingTimeLong(1)).toBe('1 día');
    expect(formatHoldingTimeLong(2)).toBe('2 días');
    expect(formatHoldingTimeLong(30)).toBe('1 mes');
    expect(formatHoldingTimeLong(61)).toBe('2 meses 1 día');
    expect(formatHoldingTimeLong(365)).toBe('1 año');
    expect(formatHoldingTimeLong(760)).toBe('2 años 1 mes');
  });
});

describe('formatCurrency / formatUsd', () => {
  test('formato español en las dos monedas, con punto de miles siempre', () => {
    expect(norm(formatCurrency(1234.5))).toBe('1.234,50 €');
    expect(norm(formatCurrency(1022.05))).toBe('1.022,05 €');
    expect(norm(formatCurrency(1234567.891, 'USD'))).toBe('1.234.567,89 $');
    expect(norm(formatUsd(1234.5))).toBe('1.234,50 $');
  });

  test('signo menos tipográfico y sin "−0,00"', () => {
    expect(norm(formatUsd(-5))).toBe('−5,00 $');
    expect(norm(formatCurrency(-0.001))).toBe('0,00 €');
  });

  test('decimales configurables (ejes de gráficos)', () => {
    expect(norm(formatCurrency(27000, 'EUR', { decimals: 0 }))).toBe('27.000 €');
  });

  test('valores no numéricos se formatean como 0', () => {
    expect(norm(formatCurrency(NaN))).toBe('0,00 €');
    expect(norm(formatCurrency('abc'))).toBe('0,00 €');
    expect(norm(formatUsd(undefined))).toBe('0,00 $');
  });

  test('las instancias de Intl se reutilizan (misma salida en llamadas repetidas)', () => {
    const a = formatCurrency(10);
    const b = formatCurrency(10);
    expect(a).toBe(b);
  });
});

describe('formatSignedCurrency', () => {
  test('el signo siempre, salvo en cero', () => {
    expect(norm(formatSignedCurrency(1442.32))).toBe('+1.442,32 €');
    expect(norm(formatSignedCurrency(-50, 'USD'))).toBe('−50,00 $');
    expect(norm(formatSignedCurrency(0))).toBe('0,00 €');
    expect(norm(formatSignedCurrency(-0.001))).toBe('0,00 €');
  });
});

describe('formatQuantity / formatNumber / formatRate', () => {
  test('las cantidades se ven con todos sus decimales', () => {
    expect(formatQuantity(75.30735029)).toBe('75,30735029');
    expect(formatQuantity(1234.56789)).toBe('1.234,56789');
    expect(formatQuantity(5)).toBe('5,00');
    // El ruido de coma flotante no llega a verse
    expect(formatQuantity(0.1 + 0.2)).toBe('0,30');
  });

  test('movimientos de una cantidad, con su sentido', () => {
    expect(formatSignedQuantity(2.5)).toBe('+2,50');
    expect(formatSignedQuantity(-1.25)).toBe('−1,25');
    expect(formatSignedQuantity(0)).toBe('0,00');
  });

  test('números y tipos de cambio', () => {
    expect(formatNumber(1234.5)).toBe('1.234,5');
    expect(formatNumber(-3, { minimumFractionDigits: 1 })).toBe('−3,0');
    expect(formatRate(1.1712)).toBe('1,1712');
    expect(formatRate(0.85, 2)).toBe('0,85');
  });
});

describe('formatPrice', () => {
  test('más decimales solo por debajo de 1 $', () => {
    expect(norm(formatPrice(1234.5))).toBe('1.234,50 $');
    expect(norm(formatPrice(0.123456))).toBe('0,1235 $');
  });
});

describe('formatPercent / formatSignedPercent', () => {
  test('el "+" solo en resultados', () => {
    expect(norm(formatPercent(12.345))).toBe('12,35 %');
    expect(norm(formatPercent(100, 0))).toBe('100 %');
    expect(norm(formatSignedPercent(12.345))).toBe('+12,35 %');
    expect(norm(formatSignedPercent(-8.05))).toBe('−8,05 %');
    expect(norm(formatSignedPercent(0))).toBe('0,00 %');
    expect(norm(formatSignedPercent(NaN, 1))).toBe('0,0 %');
  });
});

describe('formatDate', () => {
  test('fechas válidas e inválidas', () => {
    expect(formatDate(null)).toBe('-');
    expect(formatDate('no-date')).toBe('-');
    expect(formatDate('2026-01-15T12:00:00Z')).toMatch(/15/);
  });
});

describe('formatMonthYear / formatReportPeriod', () => {
  test('convierte YYYY-MM a texto', () => {
    expect(formatMonthYear('2025-08')).toBe('agosto 2025');
    expect(formatMonthYear('')).toBe('');
    expect(formatMonthYear('2025')).toBe('2025');
  });

  test('periodos', () => {
    expect(formatReportPeriod('2025-08', '2026-08')).toBe('agosto 2025 - agosto 2026');
    expect(formatReportPeriod('2025-08', '2025-08')).toBe('agosto 2025');
    expect(formatReportPeriod('', '2025-08')).toBe('agosto 2025');
    expect(formatReportPeriod('2025-08', '')).toBe('agosto 2025');
  });
});

describe('formatDuration', () => {
  test('días, horas y minutos', () => {
    expect(formatDuration('2026-01-01T10:00:00Z', '2026-01-03T15:30:00Z')).toBe('2d 5h 30m');
    expect(formatDuration('2026-01-01T10:00:00Z', '2026-01-01T10:45:00Z')).toBe('45m');
    expect(formatDuration('2026-01-01T10:00:00Z', '2026-01-02T10:00:00Z')).toBe('1d');
    expect(formatDuration('2026-01-01T10:00:00Z', '2026-01-01T13:00:00Z')).toBe('3h');
    expect(formatDuration('2026-01-01T10:00:00Z', '2026-01-01T10:00:00Z')).toBe('0m');
    expect(formatDuration('2026-01-02', '2026-01-01')).toBe('0m');
    expect(formatDuration('x', '2026-01-01')).toBe('-');
  });
});

describe('formatDurationMinutes', () => {
  test('convierte minutos en días, horas y minutos', () => {
    expect(formatDurationMinutes(8760)).toBe('6d 2h');
    expect(formatDurationMinutes(95)).toBe('1h 35m');
    expect(formatDurationMinutes(45.9)).toBe('45m');
    expect(formatDurationMinutes(0)).toBe('0m');
    expect(formatDurationMinutes(-10)).toBe('0m');
    expect(formatDurationMinutes('x')).toBe('0m');
  });
});
