import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import {
  createTransaction,
  findAllUserTransactions,
  findTransactionsByUser,
} from '@/lib/repository/transaction.repository';
import {
  findAssetByTicker,
  findAssetsByTickers,
  setAssetsActive,
  upsertAsset,
} from '@/lib/repository/asset.repository';
import { jsonError, readJsonBody, validationError } from '@/lib/api/http';
import { validateNewTransaction, TRANSACTION_TYPES } from '@/lib/validation/transaction';
import { normalizeTicker, toValidDate } from '@/lib/validation/common';
import { buildPortfolio, checkSellCoverage } from '@/lib/utils/portfolio';
import { formatCoverageQuantity } from '@/lib/utils/transactionRules';
import {
  StakingError,
  createSaleWithStaking,
  findStakingEventsByUser,
  resolveSaleReward,
} from '@/lib/repository/staking.repository';
import { validateSaleStaking } from '@/lib/validation/staking';
import { uncollectedRewards } from '@/lib/utils/stakingLedger';

function parseNonNegativeInt(value, fallback) {
  const number = parseInt(value ?? '', 10);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

/**
 * GET /api/transactions — transacciones del usuario (más recientes primero). Las ventas llevan lo que
 * se ganó o perdió con ellas (`gainLoss`, en USD, y `roi`). Las recompensas de staking no salen hasta
 * que se recogen, al retirar algo de ese staking.
 * Sin `limit` devuelve todas. Filtros: ticker, type, startDate, endDate, limit, offset.
 */
export async function GET(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const type = (searchParams.get('type') || '').toUpperCase();
    const filters = {
      ticker: normalizeTicker(searchParams.get('ticker') || '') || undefined,
      type: TRANSACTION_TYPES.includes(type) ? type : undefined,
      startDate: toValidDate(searchParams.get('startDate')) || undefined,
      endDate: toValidDate(searchParams.get('endDate')) || undefined,
      limit: parseNonNegativeInt(searchParams.get('limit'), 0),
      offset: parseNonNegativeInt(searchParams.get('offset'), 0),
    };

    const [all, stakingEvents] = await Promise.all([
      findAllUserTransactions(auth.userId),
      findStakingEventsByUser(auth.userId),
    ]);
    const uncollected = uncollectedRewards({ transactions: all, events: stakingEvents }).now;
    const results = await findTransactionsByUser(auth.userId, { ...filters, excludeIds: [...uncollected] });

    // Con todo el historial, aunque se filtre: el coste de una venta sale de las compras anteriores
    const trades = new Map(buildPortfolio(all, stakingEvents).realizedTrades.map((trade) => [trade.transactionId, trade]));

    const assetInfo = await findAssetsByTickers(results.map((tx) => tx.assetTicker));
    const assetMap = new Map(assetInfo.map((asset) => [asset.ticker, asset]));

    const transactions = results.map((tx) => ({
      ...tx,
      asset: assetMap.get(tx.assetTicker),
      gainLoss: trades.get(tx.id)?.gainLoss ?? null,
      roi: trades.get(tx.id)?.roi ?? null,
    }));

    return NextResponse.json({
      transactions,
      total: all.length - uncollected.size,
      limit: filters.limit,
      offset: filters.offset,
    });
  } catch (error) {
    console.error('Error fetching transactions:', error);
    return jsonError('Error al obtener transacciones', 500);
  }
}

/**
 * POST /api/transactions — crear transacción (crea el asset si no existe)
 */
export async function POST(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const body = (await readJsonBody(request)) || {};
    const validation = validateNewTransaction(body);
    if (!validation.ok) return validationError(validation);

    // Una venta de cripto puede traer lo que se ha sacado del staking para hacerla
    const staking = validateSaleStaking(body.staking);
    if (!staking.ok) return validationError(staking);

    const { ticker, type, assetType, quantity, pricePerUnit, fees, date } = validation.data;

    // Una venta no puede superar lo que hay en cartera de ese activo en su fecha
    if (type === 'SELL') {
      staking.data.reward = await resolveSaleReward({ userId: auth.userId, ticker, date, staking: staking.data });
      const current = await findTransactionsByUser(auth.userId, { ticker });
      const simulated = [
        ...current,
        // La recompensa que completa la venta entra en cartera antes que ella
        { id: 0, assetTicker: ticker, type: 'BUY', quantity: staking.data.reward, pricePerUnit: 0, fees: 0, date },
        { id: Number.MAX_SAFE_INTEGER, assetTicker: ticker, type, quantity, pricePerUnit, fees, date },
      ];
      const coverage = checkSellCoverage(current, simulated);

      if (!coverage.ok) {
        const available = Math.max(0, quantity - staking.data.reward - coverage.missingQuantity);
        return jsonError(
          `No puedes vender ${formatCoverageQuantity(quantity)} ${ticker}: en esa fecha solo tienes ${formatCoverageQuantity(available)}`,
          400
        );
      }
    }

    const existingAsset = await findAssetByTicker(ticker);
    if (!existingAsset) {
      await upsertAsset({ ticker, type: assetType });
    } else if (existingAsset.isActive === false) {
      // El cron desactiva los assets sin posiciones; al volver a operar hay que reactivarlo
      // para que su precio se actualice de nuevo.
      await setAssetsActive([ticker], true);
    }

    const values = { userId: auth.userId, assetTicker: ticker, type, quantity, pricePerUnit, fees, date };
    const created =
      type === 'SELL' ? await createSaleWithStaking({ sale: values, staking: staking.data }) : await createTransaction(values);

    return NextResponse.json(
      {
        message: 'Transacción creada exitosamente',
        transactionId: created?.id ?? null,
        transaction: created,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof StakingError) return jsonError(error.message, error.status);
    console.error('Error creating transaction:', error);
    return jsonError('Error al crear transacción', 500);
  }
}
