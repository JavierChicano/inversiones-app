import { db } from '../db/index.ts';
import { providerStatus } from '../db/schema.js';
import { eq, sql } from 'drizzle-orm';

/**
 * Estado guardado de un proveedor de precios, o null si aún no se ha anotado nada.
 * @param {string} provider
 */
export async function findProviderStatus(provider) {
  const rows = await db.select().from(providerStatus).where(eq(providerStatus.provider, provider)).limit(1);
  return rows[0] ?? null;
}

/**
 * Anota una ejecución correcta: corta la racha de fallos. El motivo del último fallo se conserva
 * para poder consultarlo después.
 * @param {string} provider
 * @param {Date} [now]
 */
export async function recordProviderSuccess(provider, now = new Date()) {
  await db
    .insert(providerStatus)
    .values({ provider, consecutiveFailures: 0, failingSince: null, lastSuccessAt: now })
    .onConflictDoUpdate({
      target: providerStatus.provider,
      set: { consecutiveFailures: 0, failingSince: null, lastSuccessAt: now },
    });
}

/**
 * Anota una ejecución fallida: suma uno a la racha y recuerda cuándo empezó y por qué falla.
 * @param {string} provider
 * @param {string} reason
 * @param {Date} [now]
 */
export async function recordProviderFailure(provider, reason, now = new Date()) {
  const lastError = String(reason || 'error desconocido').slice(0, 300);
  // Las columnas `timestamp` de Drizzle guardan segundos
  const nowSeconds = Math.floor(now.getTime() / 1000);

  await db
    .insert(providerStatus)
    .values({ provider, consecutiveFailures: 1, failingSince: now, lastError, lastFailureAt: now })
    .onConflictDoUpdate({
      target: providerStatus.provider,
      set: {
        consecutiveFailures: sql`${providerStatus.consecutiveFailures} + 1`,
        failingSince: sql`COALESCE(${providerStatus.failingSince}, ${nowSeconds})`,
        lastError,
        lastFailureAt: now,
      },
    });
}
