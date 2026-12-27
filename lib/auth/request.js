import { NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { verifyToken } from './jwt.js';
import { isSimulationOwner } from './simulationOwner.js';
import { findSessionState } from '../repository/session.repository.js';

/**
 * Extrae el token Bearer de la cabecera Authorization.
 * @param {Request} request
 * @returns {string|null}
 */
export function getBearerToken(request) {
  const header = request.headers.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Token de la petición: cabecera Authorization o, si se permite, cookie `auth_token`. */
function getRequestToken(request, { allowCookie = false } = {}) {
  let token = getBearerToken(request);

  if (!token && allowCookie) {
    token = request.cookies?.get?.('auth_token')?.value || null;
  }

  return token;
}

/** Huella de un token: es lo que se guarda al revocarlo, nunca el token en claro. */
export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

/**
 * Devuelve el userId del token comprobando solo firma y caducidad (sin consultar la base de
 * datos). Para autorizar una petición usa `requireUser`, que además comprueba revocaciones.
 * @param {Request} request
 * @param {{ allowCookie?: boolean }} [options]
 * @returns {string|null}
 */
export function getUserIdFromRequest(request, options) {
  const decoded = verifyToken(getRequestToken(request, options));
  return decoded?.userId || null;
}

/**
 * Un token deja de valer si se emitió antes del último cambio de contraseña.
 * @param {{ iat?: number }} decoded - Payload del JWT (`iat` en segundos)
 * @param {Date|null|undefined} passwordChangedAt
 */
export function isIssuedBeforePasswordChange(decoded, passwordChangedAt) {
  if (!passwordChangedAt) return false;

  const changedAtSeconds = Math.floor(new Date(passwordChangedAt).getTime() / 1000);
  if (!Number.isFinite(changedAtSeconds)) return false;

  return (Number(decoded?.iat) || 0) < changedAtSeconds;
}

/**
 * Valida un token de sesión por completo: firma y caducidad, que el usuario exista, que el
 * token no se haya revocado al cerrar sesión y que no sea anterior al último cambio de contraseña.
 * @param {string|null} token
 * @returns {Promise<
 *   { ok: true, user: object, decoded: object } |
 *   { ok: false, reason: 'missing'|'invalid'|'user_not_found'|'revoked' }
 * >}
 */
export async function validateSessionToken(token) {
  if (!token) return { ok: false, reason: 'missing' };

  const decoded = verifyToken(token);
  if (!decoded?.userId) return { ok: false, reason: 'invalid' };

  const { user, revoked } = await findSessionState(decoded.userId, hashToken(token));
  if (!user) return { ok: false, reason: 'user_not_found' };

  if (revoked || isIssuedBeforePasswordChange(decoded, user.passwordChangedAt)) {
    return { ok: false, reason: 'revoked' };
  }

  return { ok: true, user, decoded };
}

/**
 * Comprueba la autenticación y devuelve el usuario o una respuesta 401 lista para devolver.
 * Uso: `const auth = await requireUser(request); if (auth.error) return auth.error;`
 * @param {Request} request
 * @param {{ allowCookie?: boolean }} [options]
 * @returns {Promise<{ userId: string, email: string, error?: undefined } | { userId?: undefined, error: NextResponse }>}
 */
export async function requireUser(request, options) {
  const session = await validateSessionToken(getRequestToken(request, options));

  if (!session.ok) {
    return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  }

  return { userId: session.user.id, email: session.user.email };
}

/**
 * Como `requireUser`, pero solo deja pasar a la cuenta de la simulación (SIMULATION_OWNER_EMAIL).
 * Es lo que deben usar todas las rutas de `/api/simulation/*`. A cualquier otro usuario con sesión
 * se le responde 404, igual que si la ruta no existiera.
 * @param {Request} request
 * @param {{ allowCookie?: boolean }} [options]
 * @returns {Promise<{ userId: string, email: string, error?: undefined } | { userId?: undefined, error: NextResponse }>}
 */
export async function requireSimulationOwner(request, options) {
  const auth = await requireUser(request, options);
  if (auth.error) return auth;

  if (!isSimulationOwner(auth.email)) {
    return { error: NextResponse.json({ error: 'No encontrado' }, { status: 404 }) };
  }

  return auth;
}

/** Comparación en tiempo constante de dos cadenas (sobre sus huellas, para igualar longitudes). */
function safeEqual(a, b) {
  const digestA = createHash('sha256').update(String(a)).digest();
  const digestB = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(digestA, digestB);
}

/**
 * Indica si la petición viene de un cron job autorizado con CRON_SECRET.
 * @param {Request} request
 * @returns {boolean}
 */
export function isCronRequest(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const token = getBearerToken(request);
  return token !== null && safeEqual(token, secret);
}

// Una IPv4 o IPv6 (con zona o puerto, como mucho) cabe de sobra en 64 caracteres de este juego
const IP_SHAPE = /^[0-9a-fA-F:.%[\]]{2,64}$/;

/**
 * IP del cliente según el proxy de la plataforma (para limitar intentos); 'unknown' si no llega.
 * El valor acaba formando parte de una clave de `rate_limits`, así que solo se acepta algo con
 * forma de IP: una cabecera manipulada no puede colar textos arbitrarios ni enormes.
 */
export function getClientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for') || '';
  const candidate = (forwarded.split(',')[0] || request.headers.get('x-real-ip') || '').trim();
  return IP_SHAPE.test(candidate) ? candidate.toLowerCase() : 'unknown';
}
