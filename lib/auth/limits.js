import { consumeRateLimit, refundRateLimit, resetRateLimit } from '../rateLimit.js';
import { jsonError } from '../api/http.js';

/**
 * Límites de intentos de las rutas de autenticación (contadores en la tabla `rate_limits`).
 * Las ventanas son fijas; al agotarse el cupo la ruta responde 429 con `Retry-After`.
 */

const MINUTE = 60 * 1000;

export const AUTH_LIMITS = {
  // Intentos de login de una misma IP contra un mismo email: es el cupo que frena la fuerza bruta
  loginEmailIp: { limit: 10, windowMs: 15 * MINUTE },
  // Intentos de login desde una misma IP, sea cual sea el email
  loginIp: { limit: 30, windowMs: 15 * MINUTE },
  // Intentos contra un mismo email sumando todas las IP. Es deliberadamente alto: si fuera bajo,
  // cualquiera que conozca el email podría dejar fuera al dueño fallando unas pocas contraseñas.
  // Con este margen hacen falta al menos 10 IP distintas para llegar a bloquearlo.
  loginEmail: { limit: 100, windowMs: 15 * MINUTE },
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
 * Anota un intento en cada cupo, en orden, ANTES de hacer el trabajo que protegen (verificar una
 * contraseña, llamar al proveedor de precios...). Anotar primero y de forma atómica es lo que
 * impide saltarse el límite lanzando muchas peticiones a la vez.
 *
 * Se detiene en el primer cupo agotado sin tocar los siguientes: por eso el orden importa, y el
 * cupo más específico debe ir primero (quien ya está bloqueado por él no gasta los generales).
 * @param {Array<[string, { limit: number, windowMs: number }]>} checks - pares [clave, límite]
 * @returns {Promise<import('next/server').NextResponse|null>} Respuesta 429 si alguno está agotado
 */
export async function consumeLimits(checks) {
  for (const [key, limit] of checks) {
    const state = await consumeRateLimit(key, limit);
    if (!state.allowed) return tooManyAttempts(state.retryAfterSeconds);
  }

  return null;
}

/** Devuelve el intento recién anotado a cada cupo (cuando resultó ser legítimo). Nunca lanza. */
export async function refundAttempt(checks) {
  try {
    await Promise.all(checks.map(([key, limit]) => refundRateLimit(key, limit)));
  } catch (error) {
    console.error('No se pudo devolver el intento al contador:', error);
  }
}

/** Olvida los intentos acumulados (tras un acierto). Nunca lanza. */
export async function clearAttempts(keys) {
  try {
    await Promise.all(keys.map((key) => resetRateLimit(key)));
  } catch (error) {
    console.error('No se pudo reiniciar el contador de intentos:', error);
  }
}
