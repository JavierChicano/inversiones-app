import { NextResponse } from 'next/server';
import { getOfficialHolidays } from '@/lib/services/marketHolidays.service';
import { jsonError } from '@/lib/api/http';

/**
 * GET /api/markets/holidays (pública)
 * Listas oficiales de festivos de los calendarios que tienen fuente (Londres y Tokio); el
 * cliente las combina con los festivos calculados por reglas (lib/utils/marketHolidays.js).
 *
 * Son datos públicos y cambian, como mucho, unas pocas veces al año: la respuesta se cachea en
 * memoria y en la CDN, de modo que las visitas no se traducen en llamadas a las fuentes.
 */
export async function GET() {
  try {
    const { calendars, complete, updatedAt } = await getOfficialHolidays();

    return NextResponse.json(
      { calendars, updatedAt },
      {
        headers: {
          'Cache-Control': complete
            ? 'public, max-age=3600, s-maxage=43200, stale-while-revalidate=604800'
            : 'public, max-age=300, s-maxage=600',
        },
      }
    );
  } catch (error) {
    console.error('Error al obtener los festivos oficiales:', error);
    return jsonError('No se pudieron obtener los festivos', 500);
  }
}
