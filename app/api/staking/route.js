import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { findAllUserTransactions } from '@/lib/repository/transaction.repository';
import { findAllAssets, findAssetByTicker } from '@/lib/repository/asset.repository';
import { StakingError, addReward, addStake, addUnstake, findStakingEventsByUser, roundCoin } from '@/lib/repository/staking.repository';
import { getStakingSummary } from '@/lib/utils/staking.utils';
import { buildStakingLedgers, rewardsUntil, yieldByPeriod } from '@/lib/utils/stakingLedger';
import { buildHoldings, buildPortfolio, summarizeOpenPositions } from '@/lib/utils/portfolio';
import { jsonError, readJsonBody, validationError } from '@/lib/api/http';
import { validateNewStakingPosition, validateReward, validateUnstake } from '@/lib/validation/staking';

/** APY de la simulación «si todo tu dinero estuviera en staking» */
const SIMULATED_APY = 6;

/**
 * GET /api/staking — resumen, criptos en cartera y un staking por etapa, con sus movimientos dentro
 */
export async function GET(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const [transactions, allAssets, events] = await Promise.all([
      findAllUserTransactions(auth.userId),
      findAllAssets(),
      findStakingEventsByUser(auth.userId),
    ]);

    const assetMap = new Map(allAssets.map((asset) => [asset.ticker, asset]));
    const priceOf = (ticker) => assetMap.get(ticker)?.currentPrice || 0;
    const holdings = buildHoldings(transactions, (ticker) => assetMap.get(ticker)?.type === 'CRYPTO');
    const now = new Date();
    const ledgers = buildStakingLedgers({ transactions, events, now });
    const salesById = new Map(transactions.filter((tx) => tx.type === 'SELL').map((tx) => [tx.id, tx]));

    const stakings = [...ledgers.entries()]
      .flatMap(([ticker, ledger]) =>
        ledger.stakings.map((staking) => ({
          ...staking,
          assetTicker: ticker,
          assetName: assetMap.get(ticker)?.name || ticker,
          currentPrice: priceOf(ticker),
          movements: staking.movements.map((movement) => {
            const sale = movement.type === 'UNSTAKE' ? salesById.get(movement.transactionId) : null;
            return { ...movement, saleQuantity: sale?.quantity ?? null };
          }),
        }))
      )
      .sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || b.startDate.localeCompare(a.startDate));

    const ownedByTicker = Object.entries(holdings)
      .filter(([, quantity]) => quantity > 0)
      .map(([ticker, quantity]) => {
        const staked = roundCoin(ledgers.get(ticker)?.staked ?? 0);
        return {
          ticker,
          name: assetMap.get(ticker)?.name || ticker,
          quantity,
          staked,
          available: Math.max(0, roundCoin(quantity - staked)),
          // Para restarlo del total acumulado que marca el bróker
          rewardsNoted: roundCoin(rewardsUntil(events.filter((event) => event.assetTicker === ticker), now)),
          currentPrice: priceOf(ticker),
          usdValue: quantity * priceOf(ticker),
        };
      })
      .sort((a, b) => b.usdValue - a.usdValue);

    const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
    const open = stakings.filter((staking) => staking.isOpen);
    const totalCryptoUsdValue = sum(ownedByTicker, (item) => item.usdValue);
    const estimates = open.map((item) => yieldByPeriod(item.amount * item.currentPrice, item.apy));
    // Toda la cartera, también las acciones, con la misma valoración que Vista general
    const { totalCurrentValue: portfolioUsdValue } = summarizeOpenPositions(buildPortfolio(transactions, events), {
      priceMap: Object.fromEntries(allAssets.map((asset) => [asset.ticker, asset.currentPrice])),
      now,
    });
    const totalStakedUsdValue = sum(open, (item) => item.amount * item.currentPrice);

    return NextResponse.json({
      summary: {
        ...getStakingSummary({ totalCryptoOwned: totalCryptoUsdValue, totalStaked: totalStakedUsdValue }),
        totalCryptoUsdValue,
        totalStakedUsdValue,
        rewardsUsdValue: sum(stakings, (item) => item.rewards * item.currentPrice),
        estimatedUsd: {
          day: sum(estimates, (item) => item.day),
          month: sum(estimates, (item) => item.month),
          year: sum(estimates, (item) => item.year),
        },
        simulation: { apy: SIMULATED_APY, baseUsd: portfolioUsdValue, ...yieldByPeriod(portfolioUsdValue, SIMULATED_APY) },
        ownedByTicker,
      },
      stakings,
    });
  } catch (error) {
    console.error('Error al obtener datos de staking:', error);
    return jsonError('Error al obtener datos de staking', 500);
  }
}

/**
 * POST /api/staking — registrar un movimiento. `type`: STAKE (por defecto), UNSTAKE o REWARD
 */
export async function POST(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const body = (await readJsonBody(request)) || {};
    const type = body.type ?? 'STAKE';
    const validate = { STAKE: validateNewStakingPosition, UNSTAKE: validateUnstake, REWARD: validateReward }[type];
    if (!validate) return jsonError('Tipo de movimiento inválido', 400);

    const validation = validate(body);
    if (!validation.ok) return validationError(validation);

    const data = { userId: auth.userId, ...validation.data };

    if (type === 'STAKE') {
      const asset = await findAssetByTicker(data.assetTicker);
      if (!asset) return jsonError('El activo no existe', 400);
      if (asset.type !== 'CRYPTO') return jsonError('Solo se permiten activos de tipo CRYPTO para staking', 400);

      const { action, event } = await addStake(data);
      return NextResponse.json({ message: 'Alta de staking guardada', action, movementId: event.id }, { status: 201 });
    }

    const event = await (type === 'UNSTAKE' ? addUnstake : addReward)(data);
    return NextResponse.json(
      { message: 'Movimiento de staking guardado', movementId: event.id, ...(type === 'REWARD' && { rewardAmount: event.rewardAmount }) },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof StakingError) return jsonError(error.message, error.status);
    console.error('Error al guardar el movimiento de staking:', error);
    return jsonError('Error al guardar el movimiento de staking', 500);
  }
}
