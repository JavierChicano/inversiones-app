import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { findAssetByTicker, findAssetsByTickers, upsertAsset } from '@/lib/repository/asset.repository';
import { createLeveragedPosition, findLeveragedPositionsByUser } from '@/lib/repository/leverage.repository';
import { jsonError, readJsonBody, validationError } from '@/lib/api/http';
import { validateNewLeveragedPosition } from '@/lib/validation/leverage';
import {
  LIQUIDATION_LEVEL,
  calculateLiquidationPrice,
  enrichLeveragedPositions,
  summarizeLeveragedPositions,
} from '@/lib/utils/leverage';
import { DEFAULT_EUR_USD_RATE } from '@/lib/utils/currencyExchangeMetrics';

const FX_TICKER = 'EURUSD';

/**
 * GET /api/leverage — resumen, posiciones abiertas (valoradas a precio actual) e historial de cerradas
 */
export async function GET(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const positions = await findLeveragedPositionsByUser(auth.userId);
    const assetRows = await findAssetsByTickers([...new Set(positions.map((position) => position.assetTicker)), FX_TICKER]);
    const assetMap = new Map(assetRows.map((asset) => [asset.ticker, asset]));

    const { openPositions, closedPositions } = enrichLeveragedPositions(positions, assetMap);
    const summary = summarizeLeveragedPositions(openPositions, closedPositions);

    // Todo va en USD; la página enseña los importes en EUR con este tipo (mismo que /api/dashboard/stats)
    const fxPrice = Number(assetMap.get(FX_TICKER)?.currentPrice) || 0;
    const eurUsd = fxPrice > 0 ? fxPrice : DEFAULT_EUR_USD_RATE;

    return NextResponse.json({
      summary,
      openPositions,
      closedPositions,
      exchangeRate: { eurUsd },
      config: { liquidationLevel: LIQUIDATION_LEVEL },
    });
  } catch (error) {
    console.error('Error al obtener posiciones apalancadas:', error);
    return jsonError('Error al obtener posiciones apalancadas', 500);
  }
}

/**
 * POST /api/leverage — abrir una posición apalancada (crea el asset si no existe)
 */
export async function POST(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const validation = validateNewLeveragedPosition((await readJsonBody(request)) || {});
    if (!validation.ok) return validationError(validation);

    const { assetTicker, assetType, ...positionData } = validation.data;

    const existingAsset = await findAssetByTicker(assetTicker);
    if (!existingAsset) {
      await upsertAsset({ ticker: assetTicker, type: assetType });
    }

    const created = await createLeveragedPosition({ ...positionData, assetTicker, userId: auth.userId });

    return NextResponse.json(
      {
        message: 'Posición apalancada abierta exitosamente',
        positionId: created?.id ?? null,
        position: { ...created, liquidationPrice: calculateLiquidationPrice(created) },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error al abrir posición apalancada:', error);
    return jsonError('Error al abrir posición apalancada', 500);
  }
}
