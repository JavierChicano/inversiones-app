import { NextResponse } from 'next/server';
import { AUTH_COOKIE_NAME, clearAuthCookie } from '@/lib/auth/cookies';
import { verifyToken } from '@/lib/auth/jwt';
import { getBearerToken, hashToken } from '@/lib/auth/request';
import { deleteExpiredRevokedTokens, revokeToken } from '@/lib/repository/session.repository';

/**
 * POST /api/auth/logout
 * Borra la cookie de sesión y revoca los tokens de la petición (cabecera Authorization y cookie):
 * desde ese momento dejan de servir aunque alguien conserve una copia.
 */
export async function POST(request) {
  const response = clearAuthCookie(NextResponse.json({ success: true, message: 'Sesión cerrada' }));

  try {
    const tokens = new Set(
      [request ? getBearerToken(request) : null, request?.cookies?.get?.(AUTH_COOKIE_NAME)?.value].filter(Boolean)
    );

    for (const token of tokens) {
      // Solo se anotan tokens auténticos y aún vigentes: los demás ya no sirven para nada
      const decoded = verifyToken(token);
      if (!decoded?.exp) continue;
      await revokeToken(hashToken(token), new Date(decoded.exp * 1000));
    }

    if (tokens.size > 0) {
      await deleteExpiredRevokedTokens();
    }
  } catch (error) {
    // El cierre de sesión en el navegador no debe fallar por esto
    console.error('No se pudo revocar el token al cerrar sesión:', error);
  }

  return response;
}
