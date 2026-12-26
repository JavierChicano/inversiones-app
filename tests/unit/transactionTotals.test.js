import { expect, test } from 'bun:test';
import { transactionTotals } from '@/lib/utils/transactionTotals';

test('transactionTotals suma las comisiones al comprar y las resta al vender', () => {
  const totals = transactionTotals([
    { type: 'BUY', quantity: 2, pricePerUnit: 10, fees: 1 },
    { type: 'SELL', quantity: 1, pricePerUnit: 30, fees: 2, gainLoss: 17.5 },
    { type: 'SELL', quantity: 1, pricePerUnit: 5, gainLoss: -5.5 },
    { type: 'BUY', quantity: 0.1, pricePerUnit: 0, fees: 0 }, // recompensa de staking
  ]);
  expect(totals).toEqual({ bought: 21, sold: 33, fees: 3, gainLoss: 12, buyCount: 1, sellCount: 2, winningSells: 1 });
});
