import { db } from './db/index.ts';
import { rateLimits } from './db/schema.js';
import { and, eq, lt, sql } from 'drizzle-orm';

/**
 * Limitador de ventana fija respaldado por la base de datos (tabla `rate_limits`).
 *
 * En serverless cada instancia tiene su propia memoria, así que un contador en memoria no
 * serviría: el estado se comparte guardándolo en la BD. Cada clave tiene un contador que se
 * reinicia al empezar una ventana nueva (ventanas alineadas al reloj: 12:00, 12:15...).
 */

function windowStartFor(now, windowMs) {
  return Math.floor(now / windowMs) * windowMs;
}

async function readCount(executor, key, windowStart) {
  const rows = await executor.select().from(rateLimits).where(eq(rateLimits.key, key)).limit(1);
  const row = rows[0];
  return row && Number(row.windowStart) === windowStart ? Number(row.count) || 0 : 0;
}

async function writeIncrement(executor, key, windowStart, amount) {
  await executor
    .insert(rateLimits)
    .values({ key, windowStart, count: amount })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        // Misma ventana: se acumula. Ventana nueva: el contador empieza de cero.
        count: sql`CASE WHEN ${rateLimits.windowStart} = ${windowStart} THEN ${rateLimits.count} + ${amount} ELSE ${amount} END`,
        windowStart,
      },
    });
}

/**
 * Estado de una clave en la ventana actual, sin modificarla.
 * @param {string} key
 * @param {{ limit: number, windowMs: number, now?: number }} options
 * @returns {Promise<{ count: number, remaining: number, limited: boolean, retryAfterSeconds: number }>}
 */
export async function getRateLimit(key, { limit, windowMs, now = Date.now() }) {
  const windowStart = windowStartFor(now, windowMs);
  const count = await readCount(db, key, windowStart);

  return {
    count,
    remaining: Math.max(0, limit - count),
    limited: count >= limit,
    retryAfterSeconds: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
  };
}

/**
 * Suma `amount` al contador de la ventana actual.
 * @param {string} key
 * @param {{ windowMs: number, amount?: number, now?: number }} options
 */
export async function hitRateLimit(key, { windowMs, amount = 1, now = Date.now() }) {
  await writeIncrement(db, key, windowStartFor(now, windowMs), amount);
}

/**
 * Suma 1 al contador y dice si ese intento cabe en el cupo. Es una sola sentencia (el contador
 * se incrementa y se lee a la vez), así que muchas peticiones simultáneas no pueden colarse
 * todas leyendo el mismo valor antiguo: cada una recibe un número distinto y solo pasan las
 * `limit` primeras. Los intentos rechazados también cuentan.
 * @param {string} key
 * @param {{ limit: number, windowMs: number, now?: number }} options
 * @returns {Promise<{ allowed: boolean, count: number, retryAfterSeconds: number }>}
 */
export async function consumeRateLimit(key, { limit, windowMs, now = Date.now() }) {
  const windowStart = windowStartFor(now, windowMs);

  const rows = await db
    .insert(rateLimits)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.windowStart} = ${windowStart} THEN ${rateLimits.count} + 1 ELSE 1 END`,
        windowStart,
      },
    })
    .returning({ count: rateLimits.count });

  const count = Number(rows[0]?.count) || 0;

  return {
    allowed: count <= limit,
    count,
    retryAfterSeconds: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
  };
}

/** Devuelve una unidad al cupo de la ventana actual (un intento que al final no debía contar). */
export async function refundRateLimit(key, { windowMs, now = Date.now() }) {
  await db
    .update(rateLimits)
    .set({ count: sql`MAX(${rateLimits.count} - 1, 0)` })
    .where(and(eq(rateLimits.key, key), eq(rateLimits.windowStart, windowStartFor(now, windowMs))));
}

/** Olvida el contador de una clave (p. ej. tras un login correcto). */
export async function resetRateLimit(key) {
  await db.delete(rateLimits).where(eq(rateLimits.key, key));
}

/**
 * Borra los contadores de ventanas ya cerradas hace tiempo. Sin esta limpieza la tabla solo
 * crece: cada email o IP que alguna vez intentó entrar deja una fila para siempre.
 * @param {{ olderThanMs?: number, now?: number }} [options] - Por defecto, un día (la ventana
 *   más larga en uso es de una hora).
 */
export async function purgeStaleRateLimits({ olderThanMs = 24 * 60 * 60 * 1000, now = Date.now() } = {}) {
  await db.delete(rateLimits).where(lt(rateLimits.windowStart, now - olderThanMs));
}

/**
 * Reserva hasta `wanted` unidades del cupo de la ventana actual y devuelve cuántas se conceden
 * (entre 0 y `wanted`). Lectura y escritura van en una transacción para que dos procesos
 * simultáneos no se repartan más del cupo.
 * @param {string} key
 * @param {number} wanted
 * @param {{ limit: number, windowMs: number, now?: number }} options
 * @returns {Promise<number>}
 */
export async function reserveRateLimit(key, wanted, { limit, windowMs, now = Date.now() }) {
  const requested = Math.max(0, Math.floor(wanted));
  if (requested === 0) return 0;

  const windowStart = windowStartFor(now, windowMs);

  return await db.transaction(async (tx) => {
    const used = await readCount(tx, key, windowStart);
    const granted = Math.max(0, Math.min(requested, limit - used));

    if (granted > 0) {
      await writeIncrement(tx, key, windowStart, granted);
    }

    return granted;
  });
}
