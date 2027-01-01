import { db } from '../db/index.ts';
import { transactions } from '../db/schema.js';
import { eq, desc, and, gte, lte, notInArray } from 'drizzle-orm';

/**
 * Obtener transacciones del usuario con filtros opcionales.
 * Sin `limit` (o con `limit` <= 0) devuelve todas las transacciones.
 * @param {string} userId - ID del usuario
 * @param {Object} filters - Filtros opcionales; `excludeIds` deja fuera esas transacciones
 * @returns {Promise<Array>} Lista de transacciones
 */
export async function findTransactionsByUser(userId, filters = {}) {
  const { ticker, type, startDate, endDate, limit = 0, offset = 0, excludeIds = [] } = filters;

  const conditions = [eq(transactions.userId, userId)];

  if (ticker) conditions.push(eq(transactions.assetTicker, ticker));
  if (type) conditions.push(eq(transactions.type, type));
  if (startDate) conditions.push(gte(transactions.date, new Date(startDate)));
  if (endDate) conditions.push(lte(transactions.date, new Date(endDate)));
  if (excludeIds.length > 0) conditions.push(notInArray(transactions.id, excludeIds));

  let query = db
    .select()
    .from(transactions)
    .where(and(...conditions))
    .orderBy(desc(transactions.date), desc(transactions.id));

  if (Number.isFinite(limit) && limit > 0) {
    query = query.limit(limit).offset(Number.isFinite(offset) && offset > 0 ? offset : 0);
  }

  return await query;
}

/**
 * Obtener una transacción por ID
 * @param {number} transactionId - ID de la transacción
 * @returns {Promise<Object|null>} Transacción encontrada o null
 */
export async function findTransactionById(transactionId) {
  const result = await db.select().from(transactions).where(eq(transactions.id, transactionId)).limit(1);
  return result.length > 0 ? result[0] : null;
}

/**
 * Crear una nueva transacción
 * @param {Object} transactionData - Datos de la transacción
 * @returns {Promise<Object>} Transacción creada
 */
export async function createTransaction(transactionData) {
  const { userId, assetTicker, type, quantity, pricePerUnit, fees = 0, date } = transactionData;

  const [created] = await db
    .insert(transactions)
    .values({
      userId,
      assetTicker,
      type,
      quantity: parseFloat(quantity),
      pricePerUnit: parseFloat(pricePerUnit),
      fees: parseFloat(fees) || 0,
      date: new Date(date),
      createdAt: new Date(),
    })
    .returning();

  return created;
}

/**
 * Obtener todas las transacciones de un usuario en orden cronológico
 * @param {string} userId - ID del usuario
 * @returns {Promise<Array>} Lista de transacciones
 */
export async function findAllUserTransactions(userId) {
  return await db
    .select()
    .from(transactions)
    .where(eq(transactions.userId, userId))
    .orderBy(transactions.date, transactions.id);
}

/**
 * Obtener todas las transacciones de todos los usuarios (para el cron de snapshots)
 * @returns {Promise<Array>}
 */
export async function findAllTransactions() {
  return await db.select().from(transactions).orderBy(transactions.date, transactions.id);
}
