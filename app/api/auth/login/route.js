import { NextResponse } from 'next/server';
import { validateUserCredentials } from '@/lib/repository/user.repository';
import { generateToken } from '@/lib/auth/jwt';
import { setAuthCookie } from '@/lib/auth/cookies';
import { getClientIp } from '@/lib/auth/request';
import { AUTH_LIMITS, checkLimits, clearAttempts, recordAttempt } from '@/lib/auth/limits';
import { jsonError, readJsonBody, validationError } from '@/lib/api/http';
import { validateLogin } from '@/lib/validation/auth';

export async function POST(request) {
  try {
    const validation = validateLogin((await readJsonBody(request)) || {});
    if (!validation.ok) return validationError(validation);

    const { email, password } = validation.data;

    // Cupo de contraseñas fallidas por email y por IP (frena la fuerza bruta)
    const attemptLimits = [
      [`login:${email}`, AUTH_LIMITS.loginEmail],
      [`login-ip:${getClientIp(request)}`, AUTH_LIMITS.loginIp],
    ];
    const blocked = await checkLimits(attemptLimits);
    if (blocked) return blocked;

    const user = await validateUserCredentials(email, password);

    if (!user) {
      await recordAttempt(attemptLimits);
      return jsonError('Credenciales inválidas', 401);
    }

    await clearAttempts([`login:${email}`]);

    const token = generateToken({ userId: user.id, email: user.email, name: user.name }, '7d');

    const response = NextResponse.json({
      success: true,
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        currencyPreference: user.currencyPreference,
      },
      message: 'Inicio de sesión exitoso',
    });

    return setAuthCookie(response, token);
  } catch (error) {
    console.error('Error en login:', error);
    return jsonError('Error al iniciar sesión', 500);
  }
}
