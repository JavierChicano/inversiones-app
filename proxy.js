import { NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth/jwt';
import { AUTH_COOKIE_NAME, clearAuthCookie } from '@/lib/auth/cookies';
import { buildContentSecurityPolicy, createNonce } from '@/lib/security/csp';

// Áreas privadas: el panel y la simulación con IA
const PRIVATE_SECTIONS = ['/dashboard', '/simulacion'];

function isPrivatePath(pathname) {
  return PRIVATE_SECTIONS.some((section) => pathname === section || pathname.startsWith(`${section}/`));
}

/**
 * Se ejecuta en todas las páginas (no en la API ni en los ficheros estáticos) y hace dos cosas:
 *
 *  1. Protege /dashboard/* y /simulacion/*: exige una cookie de sesión con un JWT válido. La
 *     verificación se hace en proceso (firma + expiración), sin llamadas HTTP ni a la base de
 *     datos; la existencia del usuario la comprueba el cliente con /api/auth/verify. Que la
 *     simulación sea solo de una cuenta lo decide su página en el servidor (app/simulacion/page.js).
 *  2. Pone la Content-Security-Policy con un nonce nuevo en cada petición (ver lib/security/csp.js).
 *     El nonce viaja también en la cabecera de la petición: de ahí lo lee Next.js para marcar sus
 *     scripts, y el layout raíz para el suyo.
 */
export function proxy(request) {
  if (isPrivatePath(request.nextUrl.pathname)) {
    const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
    const home = new URL('/', request.url);

    if (!token) {
      return NextResponse.redirect(home);
    }

    if (!verifyToken(token)) {
      return clearAuthCookie(NextResponse.redirect(home));
    }
  }

  const nonce = createNonce();
  const contentSecurityPolicy = buildContentSecurityPolicy(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', contentSecurityPolicy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', contentSecurityPolicy);
  return response;
}

export const config = {
  // Todo menos la API (cada ruta se autentica sola y responde JSON) y los ficheros estáticos
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
