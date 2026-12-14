import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { getPriceFeedStatus } from '@/lib/services/priceFeedStatus.service';
import { jsonError } from '@/lib/api/http';

/**
 * GET /api/system/status
 * Estado del suministro de precios: si el proveedor principal (Alpaca) lleva varias ejecuciones
 * seguidas fallando, `priceFeed.usingFallback` es true y el panel avisa de que los precios
 * salen del sistema de respaldo, con el motivo y desde cuándo.
 */
export async function GET(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    return NextResponse.json({ priceFeed: await getPriceFeedStatus() });
  } catch (error) {
    console.error('Error al consultar el estado del sistema:', error);
    return jsonError('No se pudo consultar el estado del sistema', 500);
  }
}
