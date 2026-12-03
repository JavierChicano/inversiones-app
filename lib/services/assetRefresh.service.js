import { db } from '@/lib/db/index';
import { assets, transactions, users, watchlist } from '@/lib/db/schema';
import { eq, inArray } from 'drizzle-orm';
import {
  CRYPTO_BATCH_SIZE,
  STOCK_BATCH_SIZE,
  chunkArray,
  fetchAssetPrice,
  fetchCryptoPrices,
  fetchStockPrices,
} from '@/lib/services/assetData.service';
import { getMarketStatus, shouldUpdateAsset } from '@/lib/utils/marketHours';
import { findOpenLeveragedTickersByUsers } from '@/lib/repository/leverage.repository';
import { reserveRateLimit } from '@/lib/rateLimit';

export const FX_TICKER = 'EURUSD';

/**
 * Cupo de Twelve Data (acciones, índices y forex): el plan gratuito da 8 créditos por minuto y
 * cada símbolo consultado cuesta 1, vaya solo o en lote. El cupo se lleva en la base de datos
 * (clave `twelvedata:credits`) para que lo compartan el cron, los refrescos manuales y las altas
 * de assets, aunque se ejecuten en instancias distintas. Con un plan de pago basta con subir
 * TWELVE_DATA_CREDITS_PER_MINUTE.
 */
export const TWELVE_DATA_BUDGET_KEY = 'twelvedata:credits';
const TWELVE_DATA_WINDOW_MS = 60 * 1000;
const DEFAULT_TWELVE_DATA_CREDITS = 8;

export function getTwelveDataCreditLimit() {
  const configured = parseInt(process.env.TWELVE_DATA_CREDITS_PER_MINUTE ?? '', 10);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_TWELVE_DATA_CREDITS;
}

export function getTwelveDataBudget() {
  return { limit: getTwelveDataCreditLimit(), windowMs: TWELVE_DATA_WINDOW_MS };
}

async function savePrice(ticker, price, now) {
  await db.update(assets).set({ currentPrice: price, lastUpdated: now }).where(eq(assets.ticker, ticker));
}

/**
 * Orden de prioridad para repartir un cupo escaso: primero los assets que aún no tienen precio,
 * después los que llevan más tiempo sin actualizarse. Como cada asset actualizado pasa al final
 * de la cola, las ejecuciones sucesivas van rotando por todos y ninguno se queda siempre fuera.
 */
export function sortByStaleness(assetList) {
  const lastUpdatedMs = (asset) => {
    const time = asset.lastUpdated ? new Date(asset.lastUpdated).getTime() : 0;
    return Number.isFinite(time) ? time : 0;
  };
  const hasPrice = (asset) => Number(asset.currentPrice) > 0;

  return [...assetList].sort(
    (a, b) =>
      Number(hasPrice(a)) - Number(hasPrice(b)) ||
      lastUpdatedMs(a) - lastUpdatedMs(b) ||
      String(a.ticker).localeCompare(String(b.ticker))
  );
}

/**
 * Actualiza en lotes los precios de un grupo de assets del mismo tipo.
 * Nunca escribe un precio inválido: si el proveedor falla, el precio anterior se conserva.
 */
async function refreshBatch(assetList, type, fetchBatch, batchSize, now) {
  const results = [];

  for (const chunk of chunkArray(assetList, batchSize)) {
    const tickers = chunk.map((asset) => asset.ticker);
    let prices;

    try {
      prices = await fetchBatch(tickers);
    } catch (error) {
      console.error(`Error en batch ${type} [${tickers.join(', ')}]:`, error?.message || error);
      for (const ticker of tickers) {
        results.push({ ticker, type, success: false, error: error?.message || String(error) });
      }
      continue;
    }

    for (const ticker of tickers) {
      const price = prices.get(ticker);
      if (!price) {
        results.push({ ticker, type, success: false, error: 'Precio no disponible en la respuesta' });
        continue;
      }

      try {
        await savePrice(ticker, price, now);
        results.push({ ticker, type, success: true, price });
      } catch (error) {
        results.push({ ticker, type, success: false, error: error?.message || String(error) });
      }
    }
  }

  return results;
}

/** Tickers que siguen los usuarios indicados: operados al contado, apalancados abiertos y en watchlist. */
async function findTrackedTickers(userIds) {
  const [transactionRows, leveragedTickers, watchlistRows] = await Promise.all([
    db
      .selectDistinct({ ticker: transactions.assetTicker })
      .from(transactions)
      .where(inArray(transactions.userId, userIds)),
    findOpenLeveragedTickersByUsers(userIds),
    db.selectDistinct({ ticker: watchlist.assetTicker }).from(watchlist).where(inArray(watchlist.userId, userIds)),
  ]);

  return [
    ...new Set([
      ...transactionRows.map((row) => row.ticker),
      ...leveragedTickers,
      // Un activo en watchlist necesita precio fresco para saber si ha alcanzado su objetivo
      ...watchlistRows.map((row) => row.ticker),
    ]),
  ];
}

/**
 * Refresca los precios de los assets que siguen los usuarios indicados (o todos, en modo cron).
 *
 * Las criptomonedas (CoinGecko) se actualizan todas. Los activos de Twelve Data se ordenan por
 * antigüedad y se actualizan solo los que caben en el cupo del minuto; el resto queda
 * `deferred` para la siguiente ejecución, que los encontrará los primeros de la cola.
 *
 * @param {{ userIds?: string[], isCronJob?: boolean, now?: Date }} options
 */
export async function refreshAssetsForUsers({ userIds = [], isCronJob = false, now = new Date() } = {}) {
  let normalizedUserIds = userIds.filter(Boolean);

  if (isCronJob) {
    const allUsers = await db.select({ id: users.id }).from(users);
    normalizedUserIds = allUsers.map((user) => user.id);

    if (normalizedUserIds.length === 0) {
      return { message: 'No hay usuarios en el sistema', total: 0, updated: 0, failed: 0, failures: undefined };
    }
  }

  if (normalizedUserIds.length === 0) {
    throw new Error('User ID requerido');
  }

  const trackedTickers = await findTrackedTickers(normalizedUserIds);

  if (trackedTickers.length === 0) {
    return { message: 'No hay activos para actualizar', total: 0, updated: 0, failed: 0, failures: undefined };
  }

  const tickersList = trackedTickers.includes(FX_TICKER) ? trackedTickers : [...trackedTickers, FX_TICKER];

  const assetsToUpdate = await db.select().from(assets).where(inArray(assets.ticker, tickersList));

  const marketStatus = getMarketStatus(now);
  console.log(`Estado del mercado: ${marketStatus.message} (${marketStatus.etTime})`);

  const assetsToActuallyUpdate = isCronJob
    ? assetsToUpdate.filter((asset) => asset.isActive !== false && shouldUpdateAsset(asset.type, now))
    : assetsToUpdate;

  if (assetsToActuallyUpdate.length === 0) {
    const skippedStocks = assetsToUpdate.filter((asset) => asset.type === 'STOCK');
    console.log(`No hay assets para actualizar. Mercado cerrado, ${skippedStocks.length} acciones omitidas.`);

    return {
      message: 'Mercado cerrado, no se actualizaron acciones',
      marketStatus: marketStatus.message,
      skipped: skippedStocks.length,
      total: 0,
      updated: 0,
      failed: 0,
      failures: undefined,
    };
  }

  if (isCronJob) {
    const inactiveAssets = assetsToUpdate.filter((asset) => asset.isActive === false);
    const skippedStocks = assetsToUpdate.filter(
      (asset) => asset.isActive !== false && asset.type === 'STOCK' && !shouldUpdateAsset(asset.type, now)
    );

    if (inactiveAssets.length > 0) {
      console.log(`Assets inactivos omitidos: ${inactiveAssets.map((asset) => asset.ticker).join(', ')}`);
    }
    if (skippedStocks.length > 0) {
      console.log(`Acciones omitidas (mercado cerrado): ${skippedStocks.map((asset) => asset.ticker).join(', ')}`);
    }
  }

  const cryptos = assetsToActuallyUpdate.filter((asset) => asset.type === 'CRYPTO');

  // Acciones, índices y forex comparten el cupo por minuto de Twelve Data: se piden los más
  // desactualizados que quepan en el cupo y los demás esperan a la siguiente ejecución.
  const twelveDataQueue = sortByStaleness(
    assetsToActuallyUpdate.filter((asset) => asset.type === 'STOCK' || asset.type === 'INDEX' || asset.type === 'FIAT')
  );
  const grantedCredits = await reserveRateLimit(TWELVE_DATA_BUDGET_KEY, twelveDataQueue.length, {
    ...getTwelveDataBudget(),
    now: now.getTime(),
  });
  const twelveDataNow = twelveDataQueue.slice(0, grantedCredits);
  const deferred = twelveDataQueue.slice(grantedCredits);

  // Los índices se cotizan en Twelve Data con el mismo endpoint que las acciones
  const stocks = twelveDataNow.filter((asset) => asset.type === 'STOCK' || asset.type === 'INDEX');
  const fiats = twelveDataNow.filter((asset) => asset.type === 'FIAT');

  const results = [
    ...(await refreshBatch(stocks, 'STOCK', fetchStockPrices, STOCK_BATCH_SIZE, now)),
    ...(await refreshBatch(cryptos, 'CRYPTO', fetchCryptoPrices, CRYPTO_BATCH_SIZE, now)),
  ];

  for (const asset of fiats) {
    try {
      const price = await fetchAssetPrice(asset.ticker, asset.type);
      await savePrice(asset.ticker, price, now);
      results.push({ ticker: asset.ticker, type: asset.type, success: true, price });
    } catch (error) {
      console.error(`Error actualizando ${asset.ticker}:`, error?.message || error);
      results.push({ ticker: asset.ticker, type: asset.type, success: false, error: error?.message || String(error) });
    }
  }

  const successful = results.filter((result) => result.success);
  const failed = results.filter((result) => !result.success);

  console.log('=== API Usage Stats (refresh-assets) ===');
  console.log(
    `Twelve Data: ${twelveDataNow.length}/${getTwelveDataCreditLimit()} crédito(s) - ` +
      `Stocks: [${stocks.map((asset) => asset.ticker).join(', ')}] Forex: [${fiats.map((asset) => asset.ticker).join(', ')}]`
  );
  if (deferred.length > 0) {
    console.log(
      `Twelve Data: ${deferred.length} aplazado(s) por cupo - [${deferred.map((asset) => asset.ticker).join(', ')}]`
    );
  }
  console.log(
    `CoinGecko: ${Math.ceil(cryptos.length / CRYPTO_BATCH_SIZE)} llamada(s) - Tickers: [${cryptos.map((asset) => asset.ticker).join(', ')}]`
  );
  console.log(`Total assets actualizados: ${successful.length}`);
  if (failed.length > 0) {
    console.log(`Errores: ${failed.length} - Tickers: [${failed.map((result) => result.ticker).join(', ')}]`);
  }
  console.log('======================================');

  return {
    // Solo es un fallo si se intentó actualizar algo y no salió ni un precio
    success: !(failed.length > 0 && successful.length === 0),
    message: `Actualizados ${successful.length} activos${isCronJob ? ` para ${normalizedUserIds.length} usuarios` : ''}`,
    marketStatus: isCronJob ? marketStatus.message : undefined,
    total: assetsToActuallyUpdate.length,
    updated: successful.length,
    failed: failed.length,
    failures: failed.length > 0 ? failed : undefined,
    // Activos que no cabían en el cupo por minuto del proveedor: no son errores, van los primeros la próxima vez
    deferred: deferred.length,
    deferredTickers: deferred.length > 0 ? deferred.map((asset) => asset.ticker) : undefined,
  };
}
