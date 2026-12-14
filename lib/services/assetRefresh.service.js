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
import {
  describeAlpacaError,
  fetchAlpacaCryptoPrices,
  fetchAlpacaStockPrices,
  isAlpacaConfigured,
} from '@/lib/services/alpaca.service';
import { recordPriceFeedOutcome } from '@/lib/services/priceFeedStatus.service';
import { getMarketStatus, shouldUpdateAsset } from '@/lib/utils/marketHours';
import { findOpenLeveragedTickersByUsers } from '@/lib/repository/leverage.repository';
import { reserveRateLimit } from '@/lib/rateLimit';

export const FX_TICKER = 'EURUSD';

/**
 * Cupo de Twelve Data (tipo de cambio y respaldo de acciones): el plan gratuito da 8 créditos por
 * minuto y cada símbolo consultado cuesta 1, vaya solo o en lote. El cupo se lleva en la base de
 * datos (clave `twelvedata:credits`) para que lo compartan el cron, los refrescos manuales y las
 * altas de assets, aunque se ejecuten en instancias distintas. Con un plan de pago basta con subir
 * TWELVE_DATA_CREDITS_PER_MINUTE.
 */
export const TWELVE_DATA_BUDGET_KEY = 'twelvedata:credits';
const TWELVE_DATA_WINDOW_MS = 60 * 1000;
const DEFAULT_TWELVE_DATA_CREDITS = 8;

/**
 * Cada cuánto vuelve el cron a pedir un activo al sistema de respaldo. El cron corre cada
 * 5 minutos, pero Twelve Data también tiene un tope diario (800 créditos) y la API pública de
 * CoinGecko no está pensada para sondeos frecuentes: en respaldo se mantiene el ritmo de 20 minutos.
 */
export const BACKUP_REFRESH_MS = 20 * 60 * 1000;
/** Margen para que un activo actualizado en la ejecución de hace 20 minutos (y unos segundos) entre en esta */
const BACKUP_REFRESH_TOLERANCE_MS = 60 * 1000;

const SAVE_BATCH_SIZE = 100;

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
 * Guarda los precios del proveedor principal por lotes: una sola ida y vuelta a la base de datos
 * por cada 100 activos, en vez de una por activo.
 * @param {Array<{ asset: object, price: number }>} entries
 * @param {Date} now
 */
async function savePrices(entries, now) {
  const results = [];

  for (const chunk of chunkArray(entries, SAVE_BATCH_SIZE)) {
    try {
      await db.batch(
        chunk.map(({ asset, price }) =>
          db.update(assets).set({ currentPrice: price, lastUpdated: now }).where(eq(assets.ticker, asset.ticker))
        )
      );
      for (const { asset, price } of chunk) {
        results.push({ ticker: asset.ticker, type: asset.type, success: true, price });
      }
    } catch (error) {
      for (const { asset } of chunk) {
        results.push({ ticker: asset.ticker, type: asset.type, success: false, error: error?.message || String(error) });
      }
    }
  }

  return results;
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

/**
 * Tickers que siguen los usuarios indicados: operados al contado, apalancados abiertos y en watchlist.
 * `followedNow` son los que se siguen ahora mismo con seguridad (apalancados abiertos y watchlist),
 * a diferencia de los operados al contado, que pueden ser posiciones ya cerradas.
 */
async function findTrackedTickers(userIds) {
  const [transactionRows, leveragedTickers, watchlistRows] = await Promise.all([
    db
      .selectDistinct({ ticker: transactions.assetTicker })
      .from(transactions)
      .where(inArray(transactions.userId, userIds)),
    findOpenLeveragedTickersByUsers(userIds),
    db.selectDistinct({ ticker: watchlist.assetTicker }).from(watchlist).where(inArray(watchlist.userId, userIds)),
  ]);

  const followedNow = new Set([
    ...leveragedTickers,
    // Un activo en watchlist necesita precio fresco para saber si ha alcanzado su objetivo
    ...watchlistRows.map((row) => row.ticker),
  ]);

  return {
    tickers: [...new Set([...transactionRows.map((row) => row.ticker), ...followedNow])],
    followedNow,
  };
}

/**
 * Assets que toca refrescar.
 *  - Cron: todos los de la tabla, activos o no. El proveedor principal no limita el número de
 *    símbolos, así que no hace falta distinguir.
 *  - Refresco manual: los que sigue el usuario, sin los inactivos (posiciones ya cerradas, que
 *    marca el cron de snapshots). Se salvan el tipo de cambio y lo que el usuario sigue ahora
 *    mismo (watchlist, apalancadas abiertas), que el snapshot puede no haber reactivado todavía.
 * Devuelve null si no hay usuarios (cron) y lanza si falta el usuario (manual).
 */
async function selectAssets({ userIds, isCronJob }) {
  if (isCronJob) {
    const anyUser = await db.select({ id: users.id }).from(users).limit(1);
    if (anyUser.length === 0) return null;
    return await db.select().from(assets);
  }

  const normalizedUserIds = userIds.filter(Boolean);
  if (normalizedUserIds.length === 0) {
    throw new Error('User ID requerido');
  }

  const { tickers, followedNow } = await findTrackedTickers(normalizedUserIds);
  if (tickers.length === 0) return [];

  const tickersList = tickers.includes(FX_TICKER) ? tickers : [...tickers, FX_TICKER];
  const tracked = await db.select().from(assets).where(inArray(assets.ticker, tickersList));

  const isFrozen = (asset) =>
    asset.isActive === false && asset.ticker !== FX_TICKER && !followedNow.has(asset.ticker);

  const frozenAssets = tracked.filter(isFrozen);
  if (frozenAssets.length > 0) {
    console.log(`Assets inactivos omitidos: ${frozenAssets.map((asset) => asset.ticker).join(', ')}`);
  }

  return tracked.filter((asset) => !isFrozen(asset));
}

/**
 * Pide al proveedor principal las acciones y las criptomonedas, cada grupo en su petición.
 * Nunca lanza: devuelve los precios que haya y, aparte, el motivo de cada petición fallida.
 * `attempted` es false cuando no había nada que pedirle.
 */
async function fetchFromPrimary(stocks, cryptos, nowMs) {
  const prices = new Map();
  const errors = [];

  if (stocks.length + cryptos.length === 0) return { prices, errors, attempted: false };

  if (!isAlpacaConfigured()) {
    errors.push('sin configurar: faltan ALPACA_API_KEY o ALPACA_API_SECRET');
    return { prices, errors, attempted: true };
  }

  const [stockOutcome, cryptoOutcome] = await Promise.allSettled([
    fetchAlpacaStockPrices(stocks.map((asset) => asset.ticker), { now: nowMs }),
    fetchAlpacaCryptoPrices(cryptos.map((asset) => asset.ticker), { now: nowMs }),
  ]);

  for (const [label, outcome] of [['acciones', stockOutcome], ['cripto', cryptoOutcome]]) {
    if (outcome.status === 'fulfilled') {
      for (const [ticker, price] of outcome.value) prices.set(ticker, price);
    } else {
      errors.push(`${label}: ${describeAlpacaError(outcome.reason)}`);
    }
  }

  return { prices, errors, attempted: true };
}

/**
 * Refresca los precios de todos los assets (modo cron) o de los que sigue un usuario (refresco manual).
 *
 * 1. Proveedor principal, Alpaca: acciones y criptomonedas, todas en cada ejecución.
 * 2. Tipo de cambio EUR/USD: Twelve Data, en cada ejecución.
 * 3. Respaldo, para lo que Alpaca no haya devuelto (porque ha fallado o porque no cubre ese
 *    activo): Twelve Data para acciones e índices y CoinGecko para criptomonedas. En el cron el
 *    respaldo solo pide los activos activos, las acciones con el mercado abierto y lo que lleve
 *    20 minutos sin actualizarse; lo que no quepa en el cupo por minuto de Twelve Data queda
 *    `deferred` y entra el primero en la siguiente ejecución.
 *
 * El resultado de la consulta a Alpaca se anota para poder avisar en el panel cuando lleve varias
 * ejecuciones seguidas fallando (ver priceFeedStatus.service.js).
 *
 * @param {{ userIds?: string[], isCronJob?: boolean, now?: Date }} options
 */
export async function refreshAssetsForUsers({ userIds = [], isCronJob = false, now = new Date() } = {}) {
  const nothing = (message) => ({ message, total: 0, updated: 0, failed: 0, failures: undefined });

  const selected = await selectAssets({ userIds, isCronJob });
  if (selected === null) return nothing('No hay usuarios en el sistema');
  if (selected.length === 0) return nothing('No hay activos para actualizar');

  const nowMs = now.getTime();
  const marketStatus = getMarketStatus(now);
  console.log(`Estado del mercado: ${marketStatus.message} (${marketStatus.etTime})`);

  const stocks = selected.filter((asset) => asset.type === 'STOCK');
  const cryptos = selected.filter((asset) => asset.type === 'CRYPTO');
  // Alpaca no tiene índices, y su símbolo puede coincidir con el de una acción: van directos al respaldo
  const indices = selected.filter((asset) => asset.type === 'INDEX');

  // 1. Proveedor principal
  const primary = await fetchFromPrimary(stocks, cryptos, nowMs);
  if (primary.attempted) {
    await recordPriceFeedOutcome({ ok: primary.errors.length === 0, reason: primary.errors.join(' · '), now });
  }

  const fromPrimary = [...stocks, ...cryptos]
    .filter((asset) => primary.prices.has(asset.ticker))
    .map((asset) => ({ asset, price: primary.prices.get(asset.ticker) }));
  const results = await savePrices(fromPrimary, now);

  // 2. Lo que queda para el respaldo. En el cron se dosifica para no agotar sus cupos.
  const isDue = (asset) => {
    const updatedAt = asset.lastUpdated ? new Date(asset.lastUpdated).getTime() : 0;
    return (
      !(Number(asset.currentPrice) > 0) ||
      !Number.isFinite(updatedAt) ||
      nowMs - updatedAt >= BACKUP_REFRESH_MS - BACKUP_REFRESH_TOLERANCE_MS
    );
  };
  const isMarketOpenFor = (asset) => shouldUpdateAsset(asset.type, now);
  const backupAllowed = (asset) =>
    !isCronJob || (asset.isActive !== false && isMarketOpenFor(asset) && isDue(asset));

  const missing = [...stocks, ...cryptos, ...indices].filter((asset) => !primary.prices.has(asset.ticker));
  const skippedByMarket = isCronJob
    ? missing.filter((asset) => asset.isActive !== false && !isMarketOpenFor(asset))
    : [];
  const backup = missing.filter(backupAllowed);
  const backupStocks = backup.filter((asset) => asset.type !== 'CRYPTO');
  const backupCryptos = backup.filter((asset) => asset.type === 'CRYPTO');

  // El tipo de cambio de la app se pide siempre; otros pares de divisas, al ritmo del respaldo
  const fiats = selected
    .filter((asset) => asset.type === 'FIAT' && (asset.ticker === FX_TICKER || backupAllowed(asset)))
    .sort((a, b) => Number(b.ticker === FX_TICKER) - Number(a.ticker === FX_TICKER));

  // Twelve Data: primero el tipo de cambio y después las acciones de respaldo más desactualizadas
  // que quepan en el cupo del minuto; las demás esperan a la siguiente ejecución.
  const twelveDataQueue = [...fiats, ...sortByStaleness(backupStocks)];
  const grantedCredits = await reserveRateLimit(TWELVE_DATA_BUDGET_KEY, twelveDataQueue.length, {
    ...getTwelveDataBudget(),
    now: nowMs,
  });
  const twelveDataNow = twelveDataQueue.slice(0, grantedCredits);
  const deferred = twelveDataQueue.slice(grantedCredits);

  // Los índices se cotizan en Twelve Data con el mismo endpoint que las acciones
  const stocksNow = twelveDataNow.filter((asset) => asset.type !== 'FIAT');
  const fiatsNow = twelveDataNow.filter((asset) => asset.type === 'FIAT');

  results.push(
    ...(await refreshBatch(stocksNow, 'STOCK', fetchStockPrices, STOCK_BATCH_SIZE, now)),
    ...(await refreshBatch(backupCryptos, 'CRYPTO', fetchCryptoPrices, CRYPTO_BATCH_SIZE, now))
  );

  for (const asset of fiatsNow) {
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
  const list = (assetList) => assetList.map((asset) => asset.ticker).join(', ');

  console.log('=== API Usage Stats (refresh-assets) ===');
  if (primary.attempted) {
    console.log(
      `Alpaca: ${fromPrimary.length}/${stocks.length + cryptos.length} activo(s)` +
        (primary.errors.length > 0 ? ` - ERROR ${primary.errors.join(' · ')}` : '')
    );
  }
  console.log(
    `Twelve Data: ${twelveDataNow.length}/${getTwelveDataCreditLimit()} crédito(s) - ` +
      `Forex: [${list(fiatsNow)}] Respaldo: [${list(stocksNow)}]`
  );
  if (deferred.length > 0) {
    console.log(`Twelve Data: ${deferred.length} aplazado(s) por cupo - [${list(deferred)}]`);
  }
  if (backupCryptos.length > 0) {
    console.log(
      `CoinGecko (respaldo): ${Math.ceil(backupCryptos.length / CRYPTO_BATCH_SIZE)} llamada(s) - Tickers: [${list(backupCryptos)}]`
    );
  }
  if (skippedByMarket.length > 0) {
    console.log(`Respaldo omitido (mercado cerrado): ${list(skippedByMarket)}`);
  }
  console.log(`Total assets actualizados: ${successful.length}`);
  if (failed.length > 0) {
    console.log(`Errores: ${failed.length} - Tickers: [${failed.map((result) => result.ticker).join(', ')}]`);
  }
  console.log('======================================');

  if (results.length === 0 && deferred.length === 0) {
    if (skippedByMarket.length > 0) {
      return {
        ...nothing('Mercado cerrado, no se actualizaron acciones'),
        marketStatus: marketStatus.message,
        skipped: skippedByMarket.length,
      };
    }
    return nothing('No hay activos para actualizar');
  }

  return {
    // Solo es un fallo si se intentó actualizar algo y no salió ni un precio
    success: !(failed.length > 0 && successful.length === 0),
    message: `Actualizados ${successful.length} activos`,
    marketStatus: isCronJob ? marketStatus.message : undefined,
    total: results.length + deferred.length,
    updated: successful.length,
    failed: failed.length,
    failures: failed.length > 0 ? failed : undefined,
    // Activos que no cabían en el cupo por minuto de Twelve Data: no son errores, van los primeros la próxima vez
    deferred: deferred.length,
    deferredTickers: deferred.length > 0 ? deferred.map((asset) => asset.ticker) : undefined,
    // De dónde han salido los precios: `primary` es Alpaca; `primaryError` explica por qué se tiró del respaldo
    primary: primary.attempted ? fromPrimary.length : undefined,
    primaryError: primary.errors.length > 0 ? primary.errors.join(' · ') : undefined,
  };
}
