import { NextResponse } from 'next/server';
import { getBearerToken, validateSessionToken } from '@/lib/auth/request';
import { AUTH_COOKIE_NAME, setAuthCookie } from '@/lib/auth/cookies';
import { jsonError, readJsonBody } from '@/lib/api/http';

/**
 * Valida el token (firma, caducidad, usuario existente, no revocado) y prepara la respuesta.
 * @returns {Promise<{ error: NextResponse } | { response: NextResponse, decoded: object }>}
 */
async function verifySession(token) {
  const session = await validateSessionToken(token);

  if (!session.ok) {
    if (session.reason === 'missing') return { error: jsonError('Token no proporcionado', 401) };
    if (session.reason === 'user_not_found') return { error: jsonError('Usuario no encontrado', 404) };
    return { error: jsonError('Token inválido o expirado', 401) };
  }

  const { user, decoded } = session;

  const response = NextResponse.json({
    success: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      currencyPreference: user.currencyPreference,
    },
    valid: true,
  });

  return { response, decoded };
}

/** POST /api/auth/verify — token en el cuerpo `{ token }` */
export async function POST(request) {
  try {
    const body = (await readJsonBody(request)) || {};
    const result = await verifySession(typeof body.token === 'string' ? body.token : null);
    return result.error || result.response;
  } catch (error) {
    console.error('Error al verificar token:', error);
    return jsonError('Error al verificar token', 500);
  }
}

/**
 * GET /api/auth/verify — token en la cabecera Authorization.
 *
 * Si el token es válido y la cookie de sesión falta o es distinta, se vuelve a fijar con ese
 * mismo token: el cliente (que manda el token) y el proxy (que lee la cookie) quedan siempre
 * de acuerdo. Solo se hace aquí porque la cabecera Authorization no puede enviarla otro sitio
 * web; con el token en el cuerpo (POST) un formulario externo podría fijar una cookie ajena.
 */
export async function GET(request) {
  try {
    const token = getBearerToken(request);
    const result = await verifySession(token);
    if (result.error) return result.error;

    const cookieToken = request.cookies?.get?.(AUTH_COOKIE_NAME)?.value;
    if (cookieToken !== token) {
      const secondsLeft = Math.floor(result.decoded.exp - Date.now() / 1000);
      if (secondsLeft > 0) {
        setAuthCookie(result.response, token, secondsLeft);
      }
    }

    return result.response;
  } catch (error) {
    console.error('Error al verificar token:', error);
    return jsonError('Error al verificar token', 500);
  }
}
