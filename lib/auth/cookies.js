export const AUTH_COOKIE_NAME = 'auth_token';
export const AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 días, igual que la expiración del JWT

function baseOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
}

/**
 * Fija la cookie de sesión en la respuesta.
 * @param {import('next/server').NextResponse} response
 * @param {string} token
 * @param {number} [maxAge] - Segundos de vida; por defecto los 7 días de un token recién emitido.
 */
export function setAuthCookie(response, token, maxAge = AUTH_COOKIE_MAX_AGE) {
  response.cookies.set(AUTH_COOKIE_NAME, token, { ...baseOptions(), maxAge });
  return response;
}

/** Borra la cookie de sesión */
export function clearAuthCookie(response) {
  response.cookies.set(AUTH_COOKIE_NAME, '', { ...baseOptions(), maxAge: 0 });
  return response;
}
