import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { refreshAssetsForUsers } from '@/lib/services/assetRefresh.service';
import { AUTH_LIMITS, consumeLimits } from '@/lib/auth/limits';
import { jsonError } from '@/lib/api/http';

/** POST /api/assets/refresh-user — refresca los precios de los activos del usuario autenticado */
export async function POST(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    // Cupo por usuario: cada refresco consume créditos del proveedor de precios, que son compartidos
    const blocked = await consumeLimits([[`refresh:${auth.userId}`, AUTH_LIMITS.manualRefresh]]);
    if (blocked) return blocked;

    const result = await refreshAssetsForUsers({ userIds: [auth.userId] });

    return NextResponse.json(result, { status: result.success === false ? 502 : 200 });
  } catch (error) {
    console.error('Error al actualizar assets del usuario:', error);
    return jsonError('Error al actualizar assets', 500);
  }
}
