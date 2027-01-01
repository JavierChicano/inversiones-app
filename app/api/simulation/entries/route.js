import { NextResponse } from 'next/server';
import { requireSimulationOwner } from '@/lib/auth/request';
import { jsonError, readJsonBody } from '@/lib/api/http';
import { importModelResponse } from '@/lib/services/simulation.service';

/**
 * POST /api/simulation/entries — importa la respuesta de un modelo para la semana abierta.
 * Body: { model, response, chosenModel? } (`response` es el texto del chat, con su bloque JSON;
 * `chosenModel`, el modelo y el modo que se eligió al preguntar).
 * Si el formato no cuadra responde 400 con `errors`: todo lo que falla, de una vez.
 */
export async function POST(request) {
  try {
    const auth = await requireSimulationOwner(request);
    if (auth.error) return auth.error;

    const body = (await readJsonBody(request)) || {};
    const result = await importModelResponse(auth.userId, { model: body.model, response: body.response, chosenModel: body.chosenModel });

    if (!result.ok) {
      return NextResponse.json({ error: result.error, errors: result.errors ?? [] }, { status: result.status });
    }
    return NextResponse.json({ entryId: result.entryId }, { status: 201 });
  } catch (error) {
    console.error('Error importing simulation entry:', error);
    return jsonError('Error al importar la respuesta', 500);
  }
}
