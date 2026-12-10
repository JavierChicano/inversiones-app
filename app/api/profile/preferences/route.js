import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { toPublicUser } from '@/lib/auth/publicUser';
import { setUserNavbarMarkets } from '@/lib/repository/user.repository';
import { jsonError, readJsonBody, validationError } from '@/lib/api/http';
import { validatePreferences } from '@/lib/validation/preferences';

/**
 * PATCH /api/profile/preferences
 * Guarda las preferencias del usuario. Body `{ navbarMarkets }`: lista de ids de mercado que
 * quiere ver en la barra de navegación (vacía = ninguno) o `null` para volver a todos.
 * Devuelve el usuario actualizado, con el mismo formato que el login.
 */
export async function PATCH(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const validation = validatePreferences((await readJsonBody(request)) || {});
    if (!validation.ok) return validationError(validation);

    const user = await setUserNavbarMarkets(auth.userId, validation.data.navbarMarkets);
    if (!user) return jsonError('Usuario no encontrado', 404);

    return NextResponse.json({ success: true, user: toPublicUser(user) });
  } catch (error) {
    console.error('Error al guardar las preferencias:', error);
    return jsonError('Error al guardar las preferencias', 500);
  }
}
