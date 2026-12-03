import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { findAssetByTicker } from '@/lib/repository/asset.repository';
import { jsonError } from '@/lib/api/http';
import { normalizeTicker } from '@/lib/validation/common';

async function resolveTicker(params) {
  const { ticker } = await params;

  try {
    return normalizeTicker(decodeURIComponent(ticker || ''));
  } catch {
    // Secuencia % mal formada en la URL
    return '';
  }
}

/** GET /api/assets/[ticker] — datos actuales de un asset (precio, nombre, tipo) */
export async function GET(request, { params }) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const ticker = await resolveTicker(params);
    if (!ticker) return jsonError('Ticker inválido', 400);

    const asset = await findAssetByTicker(ticker);
    if (!asset) return jsonError('Asset no encontrado', 404);

    return NextResponse.json(asset);
  } catch (error) {
    console.error('Error fetching asset:', error);
    return jsonError('Error al obtener asset', 500);
  }
}
