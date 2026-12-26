import { NextResponse } from 'next/server';
import { validateUserCredentials } from '@/lib/repository/user.repository';
import { generateToken } from '@/lib/auth/jwt';
import { setAuthCookie } from '@/lib/auth/cookies';
import { toPublicUser } from '@/lib/auth/publicUser';
import { getClientIp } from '@/lib/auth/request';
import { AUTH_LIMITS, clearAttempts, consumeLimits, refundAttempt } from '@/lib/auth/limits';
import { jsonError, readJsonBody, validationError } from '@/lib/api/http';
import { validateLogin } from '@/lib/validation/auth';

export async function POST(request) {
  try {
    const validation = validateLogin((await readJsonBody(request)) || {});
    if (!validation.ok) return validationError(validation);

    const { email, password } = validation.data;

    // El intento se anota ANTES de comprobar la contraseña (ver consumeLimits): si se anotara
    // después, una ráfaga de peticiones simultáneas probaría decenas de contraseñas con el
    // contador todavía a cero.
    //  - IP + email: el cupo estricto. Bloquea a quien prueba contraseñas, no al dueño de la
    //    cuenta, que entra desde otra IP.
    //  - IP y email por separado: topes generales, mucho más holgados.
    const ip = getClientIp(request);
    const pairKey = `login-pair:${ip} ${email}`;
    const generalLimits = [
      [`login-ip:${ip}`, AUTH_LIMITS.loginIp],
      [`login-email:${email}`, AUTH_LIMITS.loginEmail],
    ];
    const blocked = await consumeLimits([[pairKey, AUTH_LIMITS.loginEmailIp], ...generalLimits]);
    if (blocked) return blocked;

    const user = await validateUserCredentials(email, password);

    if (!user) {
      return jsonError('Credenciales inválidas', 401);
    }

    // Un acierto no cuenta como intento: se olvida el historial de esta IP con este email y se
    // devuelve la unidad a los topes generales.
    await Promise.all([clearAttempts([pairKey]), refundAttempt(generalLimits)]);

    const token = generateToken({ userId: user.id, email: user.email, name: user.name }, '7d');

    const response = NextResponse.json({
      success: true,
      token,
      user: toPublicUser(user),
      message: 'Inicio de sesión exitoso',
    });

    return setAuthCookie(response, token);
  } catch (error) {
    console.error('Error en login:', error);
    return jsonError('Error al iniciar sesión', 500);
  }
}
