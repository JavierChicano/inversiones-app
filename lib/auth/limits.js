import { getRateLimit, hitRateLimit, resetRateLimit } from '../rateLimit.js';
import { jsonError } from '../api/http.js';

/**
 * Límites de intentos de las rutas de autenticación (contadores en la tabla `rate_limits`).
 * Las ventanas son fijas; al agotarse el cupo la ruta responde 429 con `Retry-After`.
 */

const MINUTE = 60 * 1000;

export const AUTH_LIMITS = {
  // Contraseñas fallidas para un mismo email / desde una misma IP
  loginEmail: { limit: 10, windowMs: 15 * MINUTE },
  loginIp: { limit: 30, windowMs: 15 * MINUTE },
  // Cuentas creadas desde una misma IP
  registerIp: { limit: 5, windowMs: 60 * MINUTE },
  // Contraseña actual incorrecta al cambiarla
  passwordChange: { limit: 5, windowMs: 15 * MINUTE },
  // Refrescos manuales de precios por usuario (el botón "Actualizar" ya espera 30 s en el cliente)
  manualRefresh: { limit: 3, windowMs: MINUTE },
};

/** Respuesta 429 con el tiempo de espera, lista para devolver. */
export function tooManyAttempts(retryAfterSeconds) {
  const minutes = Math.ceil(retryAfterSeconds / 60);
  const wait = retryAfterSeconds < 60 ? `${retryAfterSeconds} segundos` : `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;

  const response = jsonError(`Demasiados intentos. Inténtalo de nuevo en ${wait}.`, 429);
  response.headers.set('Retry-After', String(retryAfterSeconds));
  return response;
}

/**
 * Comprueba varios cupos a la vez.
 * @param {Array<[string, { limit: number, windowMs: number }]>} checks - pares [clave, límite]
 * @returns {Promise<import('next/server').NextResponse|null>} Respuesta 429 si alguno está agotado
 */
export async function checkLimits(checks) {
  const states = await Promise.all(checks.map(([key, limit]) => getRateLimit(key, limit)));
  const blocked = states.filter((state) => state.limited);
  if (blocked.length === 0) return null;

  return tooManyAttempts(Math.max(...blocked.map((state) => state.retryAfterSeconds)));
}

/** Anota un intento en cada cupo indicado. */
export async function recordAttempt(checks) {
  await Promise.all(checks.map(([key, limit]) => hitRateLimit(key, limit)));
}

/** Olvida los intentos acumulados (tras un acierto). Nunca lanza. */
export async function clearAttempts(keys) {
  try {
    await Promise.all(keys.map((key) => resetRateLimit(key)));
  } catch (error) {
    console.error('No se pudo reiniciar el contador de intentos:', error);
  }
}
