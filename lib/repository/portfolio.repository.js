import { db } from '../db/index.ts';
import { portfolioSnapshots } from '../db/schema.js';
import { eq, desc, and, gte, lte, sql } from 'drizzle-orm';

/**
 * Obtener snapshots del portfolio con filtros opcionales (más recientes primero)
 * @param {string} userId - ID del usuario
 * @param {Object} filters - Filtros opcionales { startDate, endDate, limit }
 * @returns {Promise<Array>} Lista de snapshots
 */
export async function findSnapshotsByUser(userId, filters = {}) {
  const { startDate, endDate, limit } = filters;

  const conditions = [eq(portfolioSnapshots.userId, userId)];

  if (startDate) {
    const parsed = new Date(startDate);
    if (!Number.isNaN(parsed.getTime())) conditions.push(gte(portfolioSnapshots.date, parsed));
  }

  if (endDate) {
    const parsed = new Date(endDate);
    if (!Number.isNaN(parsed.getTime())) conditions.push(lte(portfolioSnapshots.date, parsed));
  }

  let query = db
    .select()
    .from(portfolioSnapshots)
    .where(and(...conditions))
    .orderBy(desc(portfolioSnapshots.date), desc(portfolioSnapshots.id));

  if (Number.isFinite(limit) && limit > 0) {
    query = query.limit(limit);
  }

  return await query;
}

/** Tope de puntos de una serie muestreada, pida lo que pida el cliente */
const MAX_SAMPLED_SNAPSHOTS = 1000;

/** Fecha como la guarda la tabla: segundos desde epoch; null si falta o no es válida */
function toEpochSeconds(value) {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(time) ? Math.floor(time / 1000) : null;
}

/**
 * Serie de snapshots de un rango repartida en `maxItems` instantes equidistantes entre el primero y
 * el último, que siempre están. En cada instante va el snapshot vigente (el último guardado hasta
 * entonces) y los repetidos salen una vez, así que pueden ser menos de `maxItems`.
 *
 * El muestreo lo hace la consulta: cada instante es un salto en el índice (user_id, date), de modo
 * que las filas leídas (unas tres por punto) dependen de los puntos pedidos y no de lo largo que sea el histórico. Filtrar
 * con ROW_NUMBER() obligaría a leer el rango entero.
 *
 * @param {string} userId
 * @param {{ startDate?: Date|string|null, endDate?: Date|string|null, maxItems: number }} options
 * @returns {Promise<Array>} Snapshots en orden cronológico
 */
export async function findSampledSnapshotsByUser(userId, { startDate, endDate, maxItems }) {
  const count = Math.min(Math.floor(maxItems), MAX_SAMPLED_SNAPSHOTS);
  if (!(count > 1)) return await findSnapshotsByUser(userId, { startDate, endDate, limit: 1 });

  const from = toEpochSeconds(startDate);
  const to = toEpochSeconds(endDate);
  const inRange = sql`user_id = ${userId}${from === null ? sql`` : sql` AND date >= ${from}`}${to === null ? sql`` : sql` AND date <= ${to}`}`;

  const steps = JSON.stringify(Array.from({ length: count }, (_, index) => index));

  // CROSS JOIN fija el orden de lectura: por cada instante, un salto en el índice y una fila
  const rows = await db.all(sql`
    WITH bounds(first, last) AS MATERIALIZED (
      SELECT
        (SELECT date FROM portfolio_snapshots WHERE ${inRange} ORDER BY date ASC LIMIT 1),
        (SELECT date FROM portfolio_snapshots WHERE ${inRange} ORDER BY date DESC LIMIT 1)
    )
    SELECT p.id, p.user_id AS userId, p.date, p.total_invested AS totalInvested, p.total_value AS totalValue
    FROM bounds
    CROSS JOIN json_each(${steps}) step
    CROSS JOIN portfolio_snapshots p ON p.id = (
      SELECT s.id FROM portfolio_snapshots s
      WHERE s.user_id = ${userId}
        AND s.date >= bounds.first
        AND s.date <= bounds.first + (bounds.last - bounds.first) * step.value / ${count - 1}
      ORDER BY s.date DESC, s.id DESC
      LIMIT 1
    )
  `);

  const unique = new Map(rows.map((row) => [row.id, { ...row, date: new Date(row.date * 1000) }]));
  return [...unique.values()].sort((a, b) => a.date - b.date || a.id - b.id);
}

/**
 * Snapshot vigente en cada instante: el último guardado hasta entonces. Una sola consulta, con un
 * salto en el índice (user_id, date) por instante.
 * @param {string} userId
 * @param {Array<Date|number>} instants
 * @returns {Promise<Array<Object|null>>} Un snapshot por instante, en el mismo orden; null si no había ninguno
 */
export async function findSnapshotsAt(userId, instants) {
  if (instants.length === 0) return [];

  const rows = await db.all(sql`
    SELECT step.key AS position, p.id, p.date, p.total_invested AS totalInvested, p.total_value AS totalValue
    FROM json_each(${JSON.stringify(instants.map(toEpochSeconds))}) step
    CROSS JOIN portfolio_snapshots p ON p.id = (
      SELECT s.id FROM portfolio_snapshots s
      WHERE s.user_id = ${userId} AND s.date <= step.value
      ORDER BY s.date DESC, s.id DESC
      LIMIT 1
    )
  `);

  const found = new Map(rows.map((row) => [Number(row.position), { ...row, date: new Date(row.date * 1000) }]));
  return instants.map((_, index) => found.get(index) ?? null);
}

/**
 * Obtener un snapshot por ID
 * @param {number} snapshotId - ID del snapshot
 * @returns {Promise<Object|null>} Snapshot encontrado o null
 */
export async function findSnapshotById(snapshotId) {
  const result = await db.select().from(portfolioSnapshots).where(eq(portfolioSnapshots.id, snapshotId)).limit(1);
  return result.length > 0 ? result[0] : null;
}

function toSnapshotRow({ userId, date, totalInvested, totalValue }) {
  return {
    userId,
    date: new Date(date),
    totalInvested: parseFloat(totalInvested) || 0,
    totalValue: parseFloat(totalValue) || 0,
  };
}

/**
 * Crear un nuevo snapshot
 * @param {Object} snapshotData - { userId, date, totalInvested, totalValue }
 * @returns {Promise<Object>} Snapshot creado
 */
export async function createSnapshot(snapshotData) {
  const [created] = await db.insert(portfolioSnapshots).values(toSnapshotRow(snapshotData)).returning();
  return created;
}

/**
 * Crear varios snapshots en una sola inserción
 * @param {Array<Object>} snapshots
 * @returns {Promise<Array>} Snapshots creados
 */
export async function createSnapshots(snapshots) {
  if (!snapshots || snapshots.length === 0) return [];
  return await db.insert(portfolioSnapshots).values(snapshots.map(toSnapshotRow)).returning();
}

/**
 * Actualizar un snapshot
 * @param {number} snapshotId - ID del snapshot
 * @param {Object} updates - Campos a actualizar
 * @returns {Promise<void>}
 */
export async function updateSnapshot(snapshotId, updates) {
  const safeUpdates = {};
  if (updates.totalInvested !== undefined) safeUpdates.totalInvested = parseFloat(updates.totalInvested);
  if (updates.totalValue !== undefined) safeUpdates.totalValue = parseFloat(updates.totalValue);
  if (updates.date) safeUpdates.date = new Date(updates.date);

  if (Object.keys(safeUpdates).length === 0) return;

  await db.update(portfolioSnapshots).set(safeUpdates).where(eq(portfolioSnapshots.id, snapshotId));
}

/**
 * Eliminar un snapshot
 * @param {number} snapshotId - ID del snapshot
 * @returns {Promise<void>}
 */
export async function deleteSnapshot(snapshotId) {
  await db.delete(portfolioSnapshots).where(eq(portfolioSnapshots.id, snapshotId));
}
