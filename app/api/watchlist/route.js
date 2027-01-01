import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { findAllWatchlistByUser, createWatchlistItem } from '@/lib/repository/watchlist.repository';
import { findAssetByTicker, findAssetsByTickers, upsertAsset } from '@/lib/repository/asset.repository';
import { findAllUserTransactions } from '@/lib/repository/transaction.repository';
import { findStakingEventsByUser } from '@/lib/repository/staking.repository';
import { openPurchases } from '@/lib/utils/portfolio';
import { jsonError, readJsonBody, validationError } from '@/lib/api/http';
import { validateNewWatchlistItem } from '@/lib/validation/watchlist';

/**
 * GET /api/watchlist — activos en seguimiento con su precio actual, sus precios de compra y venta y
 * las compras que siguen en cartera
 */
export async function GET(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const [userWatchlist, transactions, stakingEvents] = await Promise.all([
      findAllWatchlistByUser(auth.userId),
      findAllUserTransactions(auth.userId),
      findStakingEventsByUser(auth.userId),
    ]);
    const purchases = openPurchases(transactions, stakingEvents);
    const assetRows = await findAssetsByTickers(userWatchlist.map((item) => item.assetTicker));
    const assetMap = new Map(assetRows.map((asset) => [asset.ticker, asset]));

    const watchlist = userWatchlist.map((item) => {
      const asset = assetMap.get(item.assetTicker);

      return {
        ...item,
        currentPrice: asset?.currentPrice || 0,
        name: asset?.name || item.assetTicker,
        type: asset?.type || 'STOCK',
        lastUpdated: asset?.lastUpdated ?? null,
        purchases: purchases.get(item.assetTicker) ?? [],
      };
    });

    return NextResponse.json({ watchlist });
  } catch (error) {
    console.error('Error fetching watchlist:', error);
    return jsonError('Error al obtener watchlist', 500);
  }
}

/**
 * POST /api/watchlist — añadir un activo (crea el asset si no existe)
 * Body: { assetTicker, buyPrice?, sellPrice?, notes?, assetType? }
 */
export async function POST(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const validation = validateNewWatchlistItem((await readJsonBody(request)) || {});
    if (!validation.ok) return validationError(validation);

    const { assetTicker, assetType, buyPrice, sellPrice, notes } = validation.data;

    const asset = await findAssetByTicker(assetTicker);
    if (!asset) {
      await upsertAsset({ ticker: assetTicker, type: assetType });
    }

    const newItem = await createWatchlistItem({
      userId: auth.userId,
      assetTicker,
      buyPrice,
      sellPrice,
      notes,
    });

    return NextResponse.json({ item: newItem }, { status: 201 });
  } catch (error) {
    console.error('Error creating watchlist item:', error);
    return jsonError('Error al agregar asset a watchlist', 500);
  }
}
