import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { generateToken } from '@/lib/auth/jwt';
import { setAuthCookie } from '@/lib/auth/cookies';
import { AUTH_LIMITS, clearAttempts, consumeLimits } from '@/lib/auth/limits';
import { changeUserPassword, findUserById, verifyUserPassword } from '@/lib/repository/user.repository';
import { jsonError, readJsonBody, validationError } from '@/lib/api/http';
import { validatePasswordChange } from '@/lib/validation/auth';

/**
 * POST /api/auth/change-password
 * Al cambiar la contraseña se invalidan todos los tokens emitidos hasta ese momento (otras
 * sesiones y copias que pudiera tener un tercero). La respuesta trae un token nuevo, y la
 * cookie de sesión se renueva, para que esta sesión siga abierta.
 */
export async function POST(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const validation = validatePasswordChange((await readJsonBody(request)) || {});
    if (!validation.ok) return validationError(validation);

    // El intento se anota antes de verificar (ver consumeLimits); un acierto lo borra más abajo
    const blocked = await consumeLimits([[`password:${auth.userId}`, AUTH_LIMITS.passwordChange]]);
    if (blocked) return blocked;

    const { currentPassword, newPassword } = validation.data;

    const isCurrentPasswordValid = await verifyUserPassword(auth.userId, currentPassword);
    if (!isCurrentPasswordValid) {
      return jsonError('La contraseña actual es incorrecta', 401);
    }

    // `iat` de los JWT va en segundos. El cambio se fecha en el segundo siguiente y el token
    // nuevo se emite con ese mismo `iat`: así cualquier token anterior, incluso uno emitido en
    // este mismo segundo, queda por detrás del cambio.
    const changedAtSeconds = Math.floor(Date.now() / 1000) + 1;
    await changeUserPassword(auth.userId, newPassword, new Date(changedAtSeconds * 1000));
    await clearAttempts([`password:${auth.userId}`]);

    const user = await findUserById(auth.userId);
    const token = generateToken(
      { userId: auth.userId, email: user?.email ?? auth.email, name: user?.name ?? null, iat: changedAtSeconds },
      '7d'
    );

    const response = NextResponse.json({
      success: true,
      message: 'Contraseña actualizada correctamente',
      token,
    });

    return setAuthCookie(response, token);
  } catch (error) {
    console.error('Error al cambiar contraseña:', error);
    return jsonError('Error interno al cambiar la contraseña', 500);
  }
}
