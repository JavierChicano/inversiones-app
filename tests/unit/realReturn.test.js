import { describe, expect, test } from 'bun:test';
import { calculateRealReturn } from '@/lib/utils/realReturn';

const day = (n) => new Date(Date.UTC(2026, 0, n));
const send = (n, amount, rate = 1) => ({ id: n, date: day(n), fromCurrency: 'EUR', toCurrency: 'USD', amount, exchangeRate: rate });
const bring = (n, amount, rate = 1) => ({ id: n, date: day(n), fromCurrency: 'USD', toCurrency: 'EUR', amount, exchangeRate: rate });
const trade = (n, type, pricePerUnit) => ({ date: day(n), type, quantity: 1, pricePerUnit, fees: 0 });
const real = (input) => calculateRealReturn({ transactions: [], exchanges: [], resultUsd: 0, eurUsd: 1, ...input });

describe('calculateRealReturn', () => {
  test('reinvertir lo ganado no cuenta como dinero puesto', () => {
    // 100 → 150, se reinvierten los 150 y bajan a 100: ni se gana ni se pierde
    const transactions = [trade(2, 'BUY', 100), trade(3, 'SELL', 150), trade(4, 'BUY', 150)];
    expect(real({ exchanges: [send(1, 100)], transactions, resultUsd: 50 - 50 })).toMatchObject({ profitEur: 0, roi: 0, contributedEur: 100, currentEur: 100 });
    // Si suben a 180, el ROI es sobre los 100 de verdad
    expect(real({ exchanges: [send(1, 100)], transactions, resultUsd: 50 + 30 }).roi).toBe(80);
  });

  test('suma el cambio de divisa: el dólar sube aunque la inversión no se mueva', () => {
    const result = real({ exchanges: [send(1, 100, 1.2)], transactions: [trade(1, 'BUY', 120)], eurUsd: 1 });
    expect(result.currencyEur).toBeCloseTo(20, 9);
    expect(result.investmentsEur).toBe(0);
    expect(result.currentEur).toBeCloseTo(120, 9);
    expect(result.roi).toBeCloseTo(20, 9);
  });

  test('retirar dinero no dispara el ROI: se mide sobre lo máximo que hubo puesto', () => {
    const result = real({ exchanges: [send(1, 100), bring(3, 90)], transactions: [trade(1, 'BUY', 90), trade(2, 'SELL', 100)], resultUsd: 10 });
    expect(result).toMatchObject({ contributedEur: 10, capitalEur: 100, profitEur: 10, currentEur: 20, roi: 10 });
  });

  test('lo gastado sin un cambio que lo explique también salió del bolsillo', () => {
    const transactions = [trade(1, 'BUY', 100), trade(2, 'SELL', 150), trade(3, 'BUY', 150)];
    expect(real({ transactions, resultUsd: 50, eurUsd: 2 })).toMatchObject({ contributedEur: 50, capitalEur: 50, roi: 50 });
  });

  test('unos céntimos de descuadre no son dinero nuevo', () => {
    expect(real({ exchanges: [send(1, 100)], transactions: [trade(1, 'BUY', 100.5)] }).contributedEur).toBe(100);
  });

  test('la garantía de un CFD cerrado vuelve con su resultado y no es dinero nuevo', () => {
    const leveraged = [{ openedAt: day(2), closedAt: day(3), status: 'CLOSED', margin: 100, netPnl: 20 }];
    const transactions = [trade(4, 'BUY', 120)];
    expect(real({ exchanges: [send(1, 100)], leveraged, transactions, resultUsd: 20 })).toMatchObject({ contributedEur: 100, roi: 20 });
  });

  test('la rentabilidad anual cuenta cada euro desde el día en que se puso', () => {
    const now = day(366); // justo un año después del día 1
    expect(real({ exchanges: [send(1, 100)], resultUsd: 10, now }).annualRoi).toBeCloseTo(10, 6);
    // Otros 100 a mitad de año: el mismo beneficio con menos dinero durante menos tiempo es más al año
    const late = real({ exchanges: [send(1, 100), send(183, 100)], resultUsd: 10, now });
    expect(late.roi).toBe(5);
    expect(late.annualRoi).toBeGreaterThan(6.5);
    expect(late.annualRoi).toBeLessThan(6.8);
    // Retirar y volver a meter lo mismo el mismo día no cambia nada
    expect(real({ exchanges: [send(1, 100), bring(50, 80), send(50, 80)], resultUsd: 10, now }).annualRoi).toBeCloseTo(10, 6);
    expect(real({ exchanges: [send(1, 100)], resultUsd: -20, now }).annualRoi).toBeCloseTo(-20, 6);
  });

  test('sin cambios de divisa, el dinero cuenta desde cada compra', () => {
    const result = real({ transactions: [trade(1, 'BUY', 100), trade(183, 'BUY', 100)], resultUsd: 10, now: day(366) });
    expect(result.contributedEur).toBe(200);
    expect(result.annualRoi).toBeCloseTo(real({ exchanges: [send(1, 100), send(183, 100)], resultUsd: 10, now: day(366) }).annualRoi, 6);
  });

  test('con menos de 90 días no se pasa a un año', () => {
    expect(real({ exchanges: [send(1, 100)], resultUsd: 10, now: day(60) }).annualRoi).toBeNull();
  });

  test('sin datos no hay ROI', () => {
    expect(real({})).toMatchObject({ profitEur: 0, contributedEur: 0, roi: null, annualRoi: null });
  });
});
