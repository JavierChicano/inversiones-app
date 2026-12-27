import { NextResponse } from 'next/server';
import { requireSimulationOwner } from '@/lib/auth/request';
import { jsonError } from '@/lib/api/http';
import { getSimulationState } from '@/lib/services/simulation.service';

/**
 * GET /api/simulation — estado completo de «Simulación IA»: semana abierta o en curso, rondas con
 * sus apuestas y precios, clasificación y, con la ventana abierta, el prompt de cada modelo.
 * Solo la cuenta de SIMULATION_OWNER_EMAIL; para las demás la ruta no existe (404).
 */
export async function GET(request) {
  try {
    const auth = await requireSimulationOwner(request);
    if (auth.error) return auth.error;

    return NextResponse.json(await getSimulationState(auth.userId));
  } catch (error) {
    console.error('Error fetching simulation:', error);
    return jsonError('Error al obtener la simulación', 500);
  }
}
