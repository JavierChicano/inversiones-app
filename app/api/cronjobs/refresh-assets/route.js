import { NextResponse } from 'next/server';
import { isCronRequest, requireUser } from '@/lib/auth/request';
import { refreshAssetsForUsers } from '@/lib/services/assetRefresh.service';
import { AUTH_LIMITS, consumeLimits } from '@/lib/auth/limits';

// Las llamadas a proveedores externos pueden tardar; margen por encima de los 10s por defecto
export const maxDuration = 60;

/**
 * POST /api/cronjobs/refresh-assets
 *  - Con `Authorization: Bearer <CRON_SECRET>`: refresca los activos de todos los usuarios (modo cron).
 *  - Con un JWT de usuario: refresca solo los activos de ese usuario.
 */
export async function POST(request) {
  try {
    if (isCronRequest(request)) {
      const result = await refreshAssetsForUsers({ userIds: [], isCronJob: true });
      // Si no se pudo actualizar ni un solo precio, el workflow debe fallar (curl --fail)
      return NextResponse.json(result, { status: result.success === false ? 502 : 200 });
    }

    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const blocked = await consumeLimits([[`refresh:${auth.userId}`, AUTH_LIMITS.manualRefresh]]);
    if (blocked) return blocked;

    const result = await refreshAssetsForUsers({ userIds: [auth.userId], isCronJob: false });
    return NextResponse.json(result, { status: result.success === false ? 502 : 200 });
  } catch (error) {
    console.error('Error en refresh-assets:', error);
    // El detalle del fallo (mensajes internos de la BD o del proveedor) solo se le da al cron,
    // que se identifica con CRON_SECRET; a un usuario se le responde con el mensaje genérico.
    const body = { error: 'Error actualizando cartera' };
    if (isCronRequest(request)) body.details = error.message;
    return NextResponse.json(body, { status: 500 });
  }
}
