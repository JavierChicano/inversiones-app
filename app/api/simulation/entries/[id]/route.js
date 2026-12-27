import { NextResponse } from 'next/server';
import { requireSimulationOwner } from '@/lib/auth/request';
import { jsonError, parsePositiveInt } from '@/lib/api/http';
import { removeModelResponse } from '@/lib/services/simulation.service';

/**
 * DELETE /api/simulation/entries/[id] — quita una respuesta importada, solo mientras su ronda no
 * ha empezado (para corregir un pegado equivocado). Después responde 409.
 */
export async function DELETE(request, { params }) {
  try {
    const auth = await requireSimulationOwner(request);
    if (auth.error) return auth.error;

    const id = parsePositiveInt((await params).id);
    if (!id) return jsonError('Id no válido');

    const result = await removeModelResponse(auth.userId, id);
    if (!result.ok) return jsonError(result.error, result.status);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error deleting simulation entry:', error);
    return jsonError('Error al quitar la respuesta', 500);
  }
}
