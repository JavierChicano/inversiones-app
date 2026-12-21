import { describe, expect, test } from 'bun:test';
import { createClient } from '@libsql/client';
import {
  buildPortfolio,
  checkSellCoverage,
  getOpenTickers,
  getUncoveredSellQuantity,
  realizedGainAt,
  summarizeOpenPositions,
} from '@/lib/utils/portfolio';
import { formatCoverageQuantity } from '@/lib/utils/transactionRules';
import { isFutureDate, toValidDate } from '@/lib/validation/common';
import { validateNewStakingPosition } from '@/lib/validation/staking';
import { generateDump, injectIntoDumpTransaction, restoreDump } from '@/lib/db/dump';

const tx = (id, type, quantity, pricePerUnit, date, assetTicker = 'AAPL') => ({
  id,
  assetTicker,
  type,
  quantity,
  pricePerUnit,
  fees: 0,
  date: new Date(date),
});

describe('motor de cartera: ventas sin cobertura', () => {
  test('una venta mayor que la posición deja constancia de lo que no estaba cubierto', () => {
    const portfolio = buildPortfolio([
      tx(1, 'BUY', 10, 100, '2025-01-01'),
      tx(2, 'SELL', 10, 120, '2025-02-01'),
      tx(3, 'SELL', 4, 130, '2025-02-02'),
    ]);

    expect(portfolio.realizedTrades.map((trade) => trade.uncoveredQuantity)).toEqual([0, 4]);
    expect(portfolio.positions.get('AAPL').uncoveredQuantity).toBe(4);
    expect(portfolio.totals.realizedGainLoss).toBe(200); // la venta sin lotes no genera P&L
  });

  test('getUncoveredSellQuantity y checkSellCoverage', () => {
    const covered = [tx(1, 'BUY', 10, 100, '2025-01-01'), tx(2, 'SELL', 6, 120, '2025-02-01')];
    expect(getUncoveredSellQuantity(covered)).toBe(0);
    expect(getUncoveredSellQuantity([])).toBe(0);

    const oversold = [...covered, tx(3, 'SELL', 6, 130, '2025-03-01')];
    expect(getUncoveredSellQuantity(oversold)).toBe(2);
    expect(checkSellCoverage(covered, oversold)).toEqual({ ok: false, missingQuantity: 2 });

    // Vender exactamente lo que queda es válido
    expect(checkSellCoverage(covered, [...covered, tx(3, 'SELL', 4, 130, '2025-03-01')])).toEqual({ ok: true });

    // Una venta fechada antes de la compra no está cubierta, aunque el neto final cuadre
    expect(checkSellCoverage([tx(1, 'BUY', 5, 100, '2025-02-01')], [tx(1, 'BUY', 5, 100, '2025-02-01'), tx(2, 'SELL', 5, 120, '2025-01-01')]).ok).toBe(false);

    // Si ya había datos inconsistentes, solo se rechaza lo que los empeora
    expect(checkSellCoverage(oversold, [...oversold, tx(4, 'BUY', 1, 90, '2025-04-01')])).toEqual({ ok: true });
    expect(checkSellCoverage(oversold, oversold.slice(0, 2))).toEqual({ ok: true });
  });

  test('los residuos de coma flotante no cuentan como venta sin cubrir', () => {
    const dust = [tx(1, 'BUY', 0.1, 100, '2025-01-01'), tx(2, 'BUY', 0.2, 100, '2025-01-02'), tx(3, 'SELL', 0.3, 120, '2025-02-01')];
    expect(getUncoveredSellQuantity(dust)).toBe(0);
    expect(checkSellCoverage([], dust)).toEqual({ ok: true });
  });

  test('getOpenTickers lista solo las posiciones con lotes abiertos', () => {
    const portfolio = buildPortfolio([
      tx(1, 'BUY', 10, 100, '2025-01-01', 'AAPL'),
      tx(2, 'BUY', 1, 50000, '2025-01-01', 'BTC'),
      tx(3, 'SELL', 1, 60000, '2025-02-01', 'BTC'),
      tx(4, 'SELL', 5, 100, '2025-02-01', 'NUNCA'), // venta sin compra previa
    ]);

    expect(getOpenTickers(portfolio)).toEqual(['AAPL']);
  });

  test('realizedGainAt devuelve el realizado acumulado hasta cada fecha', () => {
    const { realizedTrades } = buildPortfolio([
      tx(1, 'BUY', 10, 100, '2025-01-01'),
      tx(2, 'SELL', 4, 150, '2025-01-10'),
      tx(3, 'SELL', 1, 90, '2025-01-20'),
    ]);

    expect(realizedGainAt(realizedTrades, ['2025-01-05', '2025-01-10', '2025-01-15', '2025-01-25'])).toEqual([0, 200, 200, 190]);
    expect(realizedGainAt([], ['2025-01-05'])).toEqual([0]);
    expect(realizedGainAt(realizedTrades, [])).toEqual([]);
  });
});

describe('motor de cartera: posiciones sin precio', () => {
  test('se valoran a coste y se marcan, en vez de contar como pérdida total', () => {
    const portfolio = buildPortfolio([
      { ...tx(1, 'BUY', 10, 100, '2025-01-01'), fees: 10 },
      tx(2, 'BUY', 1000, 1, '2025-01-01', 'JUP'),
    ]);

    const { stockDistribution, totalCurrentValue, currentInvested } = summarizeOpenPositions(portfolio, {
      priceMap: { AAPL: 110, JUP: 0 },
      now: new Date('2025-06-01'),
    });

    const jup = stockDistribution.find((item) => item.ticker === 'JUP');
    expect(jup).toMatchObject({ hasPrice: false, currentPrice: 0, currentValue: 1000, gainLoss: 0, gainLossPercent: 0 });
    expect(jup.openLots[0]).toMatchObject({ currentValue: 1000, gainLoss: 0 });

    const aapl = stockDistribution.find((item) => item.ticker === 'AAPL');
    expect(aapl).toMatchObject({ hasPrice: true, currentValue: 1100, gainLoss: 90 });

    expect(currentInvested).toBe(2010);
    expect(totalCurrentValue).toBe(2100);
  });
});

describe('mensajes y validación', () => {
  test('formatCoverageQuantity: formato español, recorta ceros y conserva hasta 8 decimales', () => {
    expect(formatCoverageQuantity(10)).toBe('10');
    expect(formatCoverageQuantity(0.5)).toBe('0,5');
    expect(formatCoverageQuantity(0.12345678)).toBe('0,12345678');
    expect(formatCoverageQuantity(1234.5)).toBe('1.234,5');
    expect(formatCoverageQuantity(2.0000000001)).toBe('2');
    expect(formatCoverageQuantity(0)).toBe('0');
    expect(formatCoverageQuantity(NaN)).toBe('0');
  });

  test('toValidDate solo acepta formatos y rangos razonables', () => {
    expect(toValidDate('2026-01-15').toISOString()).toBe('2026-01-15T00:00:00.000Z');
    expect(toValidDate(' 2026-01-15T10:00:00Z ').toISOString()).toBe('2026-01-15T10:00:00.000Z');
    expect(toValidDate('2026-01-15T10:30')).toBeInstanceOf(Date); // <input type="datetime-local">
    expect(toValidDate(new Date('2026-01-15')).getTime()).toBe(Date.UTC(2026, 0, 15));
    expect(toValidDate(Date.UTC(2026, 0, 15)).getTime()).toBe(Date.UTC(2026, 0, 15));

    expect(toValidDate(20250115)).toBeNull(); // un número así sería el 1 de enero de 1970
    expect(toValidDate('20250115')).toBeNull();
    expect(toValidDate('15/01/2025')).toBeNull();
    expect(toValidDate('January 5, 2025')).toBeNull();
    expect(toValidDate('2999-01-01')).toBeNull();
    expect(toValidDate('1970-01-01')).toBeNull();
    expect(toValidDate('2026-13-45')).toBeNull();
    expect(toValidDate({})).toBeNull();
    expect(toValidDate(true)).toBeNull();
  });

  test('isFutureDate deja un día de margen por la zona horaria', () => {
    const now = new Date('2026-06-01T12:00:00Z');
    expect(isFutureDate(new Date('2026-06-01T00:00:00Z'), now)).toBe(false);
    expect(isFutureDate(new Date('2026-06-02T00:00:00Z'), now)).toBe(false); // "hoy" de alguien al este de UTC
    expect(isFutureDate(new Date('2026-06-03T00:00:00Z'), now)).toBe(true);
  });

  test('staking: fecha futura y magnitudes fuera de rango', () => {
    const body = { assetTicker: 'ETH', amountStaked: 1, manualApy: 5, startDate: '2026-01-01' };
    expect(validateNewStakingPosition(body).ok).toBe(true);
    expect(validateNewStakingPosition({ ...body, startDate: '2099-01-01' }).error).toBe('La fecha de inicio no puede ser futura');
    expect(validateNewStakingPosition({ ...body, amountStaked: 1e15 }).ok).toBe(false);
    expect(validateNewStakingPosition({ ...body, manualApy: 1e6 }).ok).toBe(false);
  });
});

describe('restauración de backups', () => {
  async function createDb(statements) {
    const client = createClient({ url: ':memory:' });
    await client.executeMultiple(statements);
    return client;
  }

  const SOURCE = `
    CREATE TABLE parents (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT);
    CREATE TABLE children (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES parents(id));
    INSERT INTO parents (name) VALUES ('del backup');
    INSERT INTO children (parent_id) VALUES (1);
  `;
  const CURRENT = `
    CREATE TABLE parents (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT);
    CREATE TABLE solo_actual (id INTEGER PRIMARY KEY, dato TEXT);
    INSERT INTO parents (name) VALUES ('actual 1'), ('actual 2');
    INSERT INTO solo_actual (dato) VALUES ('no está en el backup');
  `;

  async function tableNames(client) {
    const result = await client.execute(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`);
    return result.rows.map((row) => row.name);
  }

  test('injectIntoDumpTransaction mete las sentencias dentro de la transacción del dump', () => {
    const dump = 'PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n\nCREATE TABLE t (id);\nCOMMIT;\n';
    const result = injectIntoDumpTransaction(dump, ['DROP TABLE IF EXISTS "a"', 'DROP TABLE IF EXISTS "b"']);

    expect(result).toBe('PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\nDROP TABLE IF EXISTS "a";\nDROP TABLE IF EXISTS "b";\n\nCREATE TABLE t (id);\nCOMMIT;\n');
    expect(injectIntoDumpTransaction(dump, [])).toBe(dump);
    expect(() => injectIntoDumpTransaction('CREATE TABLE t (id);', ['DROP TABLE x'])).toThrow('BEGIN TRANSACTION');
  });

  test('sustituye todo el contenido actual, incluidas las tablas que no están en el dump', async () => {
    const source = await createDb(SOURCE);
    const { sql } = await generateDump(source);
    source.close();

    const target = await createDb(CURRENT);
    const summary = await restoreDump(target, sql);

    expect(summary).toEqual({ droppedTables: 2, droppedViews: 0 });
    expect(await tableNames(target)).toEqual(['children', 'parents']);
    expect((await target.execute('SELECT name FROM parents')).rows.map((row) => row.name)).toEqual(['del backup']);
    target.close();
  });

  test('si la importación falla a medias, la base de datos queda exactamente como estaba', async () => {
    const source = await createDb(SOURCE);
    const { sql } = await generateDump(source);
    source.close();

    // Dump dañado: una sentencia inválida justo antes del COMMIT, cuando las tablas ya se han borrado y recreado
    const broken = sql.replace(/COMMIT;\s*$/, 'INSERT INTO tabla_que_no_existe VALUES (1);\nCOMMIT;\n');

    const target = await createDb(CURRENT);
    await expect(restoreDump(target, broken)).rejects.toThrow();

    expect(await tableNames(target)).toEqual(['parents', 'solo_actual']);
    expect((await target.execute('SELECT name FROM parents ORDER BY id')).rows.map((row) => row.name)).toEqual(['actual 1', 'actual 2']);
    expect((await target.execute('SELECT dato FROM solo_actual')).rows[0].dato).toBe('no está en el backup');

    // Y la conexión sigue utilizable (no queda una transacción a medias)
    await target.execute(`INSERT INTO parents (name) VALUES ('después')`);
    target.close();
  });

  test('rechaza ficheros que no son un dump completo', async () => {
    const target = await createDb(CURRENT);
    await expect(restoreDump(target, 'BEGIN TRANSACTION;\nCREATE TABLE t (id);')).rejects.toThrow('no termina en COMMIT');
    expect(await tableNames(target)).toEqual(['parents', 'solo_actual']);
    target.close();
  });
});
