import { db } from '../db/index.ts';
import { simulationEntries, simulationPrices, simulationRounds } from '../db/schema.js';
import { and, asc, eq, inArray } from 'drizzle-orm';

/** Rondas de un usuario, de la más antigua a la más reciente */
export async function findRoundsByUser(userId) {
  return await db
    .select()
    .from(simulationRounds)
    .where(eq(simulationRounds.userId, userId))
    .orderBy(asc(simulationRounds.weekStart));
}

/** @returns {Promise<Object|null>} */
export async function findRoundByWeek(userId, weekStart) {
  const rows = await db
    .select()
    .from(simulationRounds)
    .where(and(eq(simulationRounds.userId, userId), eq(simulationRounds.weekStart, weekStart)))
    .limit(1);
  return rows[0] || null;
}

/** Ronda de esa semana; se crea si no existía (dos importaciones a la vez acaban en la misma) */
export async function findOrCreateRound({ userId, weekStart, commissionRate }) {
  await db
    .insert(simulationRounds)
    .values({ userId, weekStart, commissionRate, createdAt: new Date() })
    .onConflictDoNothing({ target: [simulationRounds.userId, simulationRounds.weekStart] });
  return await findRoundByWeek(userId, weekStart);
}

export async function updateRound(id, data) {
  await db.update(simulationRounds).set(data).where(eq(simulationRounds.id, id));
}

/** Borra una ronda sin respuestas (y los precios que tuviera) */
export async function deleteRound(id) {
  await db.delete(simulationPrices).where(eq(simulationPrices.roundId, id));
  await db.delete(simulationRounds).where(eq(simulationRounds.id, id));
}

export async function findEntriesByRounds(roundIds) {
  if (roundIds.length === 0) return [];
  return await db
    .select()
    .from(simulationEntries)
    .where(inArray(simulationEntries.roundId, roundIds))
    .orderBy(asc(simulationEntries.id));
}

/** @returns {Promise<Object|null>} */
export async function findEntry(roundId, model) {
  const rows = await db
    .select()
    .from(simulationEntries)
    .where(and(eq(simulationEntries.roundId, roundId), eq(simulationEntries.model, model)))
    .limit(1);
  return rows[0] || null;
}

/** @returns {Promise<{ entry: Object, round: Object }|null>} La respuesta y su ronda, si es de ese usuario */
export async function findEntryOfUser(id, userId) {
  const rows = await db
    .select({ entry: simulationEntries, round: simulationRounds })
    .from(simulationEntries)
    .innerJoin(simulationRounds, eq(simulationEntries.roundId, simulationRounds.id))
    .where(and(eq(simulationEntries.id, id), eq(simulationRounds.userId, userId)))
    .limit(1);
  return rows[0] || null;
}

/** @returns {Promise<Object|null>} La respuesta creada, o null si ese modelo ya tenía una en la ronda */
export async function createEntry(data) {
  const rows = await db
    .insert(simulationEntries)
    .values(data)
    .onConflictDoNothing({ target: [simulationEntries.roundId, simulationEntries.model] })
    .returning();
  return rows[0] || null;
}

export async function deleteEntry(id) {
  await db.delete(simulationEntries).where(eq(simulationEntries.id, id));
}

export async function findPricesByRounds(roundIds) {
  if (roundIds.length === 0) return [];
  return await db.select().from(simulationPrices).where(inArray(simulationPrices.roundId, roundIds));
}

/**
 * Guarda los precios semanales de una ronda, sustituyendo los que hubiera de cada activo.
 * @param {number} roundId
 * @param {Array<{ ticker: string, open: number, high: number, low: number, close: number, bars: string }>} rows
 */
export async function savePrices(roundId, rows) {
  for (const row of rows) {
    const values = { open: row.open, high: row.high, low: row.low, close: row.close, bars: row.bars };
    await db
      .insert(simulationPrices)
      .values({ roundId, ticker: row.ticker, ...values })
      .onConflictDoUpdate({ target: [simulationPrices.roundId, simulationPrices.ticker], set: values });
  }
}

/** Sustituye las sesiones guardadas de un activo (al añadirles el detalle por minutos) */
export async function updatePriceBars(id, bars) {
  await db.update(simulationPrices).set({ bars }).where(eq(simulationPrices.id, id));
}

/** Sustituye las apuestas guardadas de una respuesta (al añadirles el tipo de cada activo) */
export async function updateEntryBets(id, bets) {
  await db.update(simulationEntries).set({ bets }).where(eq(simulationEntries.id, id));
}
