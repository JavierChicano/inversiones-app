import { db } from '../db/index.ts';
import { revokedTokens, users } from '../db/schema.js';
import { eq, lt } from 'drizzle-orm';

/**
 * Estado necesario para validar una sesión: el usuario del token y si ese token concreto
 * ha sido revocado. Las dos lecturas se lanzan en paralelo.
 * @param {string} userId
 * @param {string} tokenHash - SHA-256 del JWT (ver lib/auth/request.js)
 * @returns {Promise<{ user: { id:string, email:string, name:string|null, currencyPreference:string|null, navbarMarkets:string|null, passwordChangedAt:Date|null } | null, revoked: boolean }>}
 */
export async function findSessionState(userId, tokenHash) {
  const [userRows, revokedRows] = await Promise.all([
    db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        currencyPreference: users.currencyPreference,
        navbarMarkets: users.navbarMarkets,
        passwordChangedAt: users.passwordChangedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    db
      .select({ tokenHash: revokedTokens.tokenHash })
      .from(revokedTokens)
      .where(eq(revokedTokens.tokenHash, tokenHash))
      .limit(1),
  ]);

  return { user: userRows[0] || null, revoked: revokedRows.length > 0 };
}

/**
 * Revoca un token (cierre de sesión). Idempotente.
 * @param {string} tokenHash
 * @param {Date} expiresAt - Caducidad del token; pasada esa fecha la fila ya no hace falta
 */
export async function revokeToken(tokenHash, expiresAt) {
  await db.insert(revokedTokens).values({ tokenHash, expiresAt }).onConflictDoNothing();
}

/** Borra las revocaciones de tokens que ya han caducado por sí solos. */
export async function deleteExpiredRevokedTokens(now = new Date()) {
  await db.delete(revokedTokens).where(lt(revokedTokens.expiresAt, now));
}
