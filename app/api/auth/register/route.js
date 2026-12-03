import { NextResponse } from 'next/server';
import { createUser } from '@/lib/repository/user.repository';
import { generateToken } from '@/lib/auth/jwt';
import { setAuthCookie } from '@/lib/auth/cookies';
import { getClientIp } from '@/lib/auth/request';
import { AUTH_LIMITS, checkLimits, recordAttempt } from '@/lib/auth/limits';
import { jsonError, readJsonBody, validationError } from '@/lib/api/http';
import { validateRegistration } from '@/lib/validation/auth';

export async function POST(request) {
  try {
    // Con REGISTRATION_DISABLED=true la app queda cerrada a cuentas nuevas
    if (process.env.REGISTRATION_DISABLED === 'true') {
      return jsonError('El registro de nuevas cuentas está desactivado', 403);
    }

    const validation = validateRegistration((await readJsonBody(request)) || {});
    if (!validation.ok) return validationError(validation);

    const signupLimit = [[`register-ip:${getClientIp(request)}`, AUTH_LIMITS.registerIp]];
    const blocked = await checkLimits(signupLimit);
    if (blocked) return blocked;

    // Cuenta cada intento válido, también los que chocan con un email ya registrado
    await recordAttempt(signupLimit);

    const { email, password, name } = validation.data;
    const user = await createUser({ email, password, name });

    const token = generateToken({ userId: user.id, email: user.email, name: user.name }, '7d');

    const response = NextResponse.json(
      {
        success: true,
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          currencyPreference: user.currencyPreference,
        },
        message: 'Usuario registrado exitosamente',
      },
      { status: 201 }
    );

    return setAuthCookie(response, token);
  } catch (error) {
    if (error?.message === 'El usuario ya existe') {
      return jsonError('El email ya está registrado', 409);
    }

    console.error('Error en registro:', error);
    return jsonError('Error al registrar usuario', 500);
  }
}
