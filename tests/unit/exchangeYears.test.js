import { describe, expect, test } from 'bun:test';
import { paginateExchangeYears } from '@/lib/utils/exchangeYears';
import { transactionTotals } from '@/lib/utils/transactionTotals';

const many = (year, count) =>
  Array.from({ length: count }, (_, k) => ({ id: `${year}-${k}`, date: new Date(year, 5, 28 - k).toISOString() }));
const view = (result) => result.groups.map((group) => [group.year, group.open, group.rows.length, group.exchanges.length]);
const newest = (_, index) => index === 0;
const all = () => true;

describe('paginateExchangeYears', () => {
  test('abre solo el año más reciente y deja los demás plegados', () => {
    const result = paginateExchangeYears([...many(2025, 4), ...many(2026, 6)], { isOpen: newest, page: 1, pageSize: 15 });
    expect(view(result)).toEqual([[2026, true, 6, 6], [2025, false, 0, 4]]);
    expect(result).toMatchObject({ page: 1, totalPages: 1, totalRows: 6 });
    expect(result.groups[0].rows[0].id).toBe('2026-0');
  });

  test('un año que no cabe sigue en la página siguiente, y el plegado sale detrás', () => {
    const data = [...many(2026, 20), ...many(2025, 4)];
    expect(view(paginateExchangeYears(data, { isOpen: newest, page: 1, pageSize: 15 }))).toEqual([[2026, true, 15, 20]]);
    expect(view(paginateExchangeYears(data, { isOpen: newest, page: 2, pageSize: 15 }))).toEqual([[2026, true, 5, 20], [2025, false, 0, 4]]);
  });

  test('una página puede tener dos años y ningún cambio se pierde ni se repite', () => {
    const data = [...many(2026, 10), ...many(2025, 10)];
    const ids = [1, 2].flatMap((page) =>
      paginateExchangeYears(data, { isOpen: all, page, pageSize: 15 }).groups.flatMap((group) => group.rows.map((row) => row.id)));
    expect(ids).toHaveLength(20);
    expect(new Set(ids).size).toBe(20);
  });

  test('con la página llena justa, el año plegado sigue accesible', () => {
    const result = paginateExchangeYears([...many(2026, 15), ...many(2025, 2)], { isOpen: newest, page: 1, pageSize: 15 });
    expect(view(result)).toEqual([[2026, true, 15, 15], [2025, false, 0, 2]]);
  });

  test('con todo plegado o una página que ya no existe, vuelve a una página válida', () => {
    const result = paginateExchangeYears([...many(2026, 20), ...many(2025, 2)], { isOpen: () => false, page: 2, pageSize: 15 });
    expect(view(result)).toEqual([[2026, false, 0, 20], [2025, false, 0, 2]]);
    expect(result).toMatchObject({ page: 1, totalPages: 1, totalRows: 0 });
  });
});

test('transactionTotals suma las comisiones al comprar y las resta al vender', () => {
  const totals = transactionTotals([
    { type: 'BUY', quantity: 2, pricePerUnit: 10, fees: 1 },
    { type: 'SELL', quantity: 1, pricePerUnit: 30, fees: 2 },
    { type: 'SELL', quantity: 1, pricePerUnit: 5 },
  ]);
  expect(totals).toEqual({ bought: 21, sold: 33 });
});
