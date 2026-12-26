import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { findAssetsForUser } from '@/lib/repository/asset.repository';
import { jsonError } from '@/lib/api/http';

/** GET /api/assets — assets que el usuario ha operado o tiene en watchlist (precio, tipo, nombre) */
export async function GET(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const assets = await findAssetsForUser(auth.userId);

    return NextResponse.json({ assets });
  } catch (error) {
    console.error('Error fetching assets:', error);
    return jsonError('Error al obtener assets', 500);
  }
}
