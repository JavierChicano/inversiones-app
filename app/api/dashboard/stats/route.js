import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { findAllUserTransactions } from '@/lib/repository/transaction.repository';
import { findAssetsByTickers } from '@/lib/repository/asset.repository';
import { findSampledSnapshotsByUser, findSnapshotsByUser } from '@/lib/repository/portfolio.repository';
import { jsonError } from '@/lib/api/http';
import { toValidDate } from '@/lib/validation/common';
import { buildDashboardStats, buildPortfolio, realizedGainAt, toTime } from '@/lib/utils/portfolio';
import { DEFAULT_EUR_USD_RATE } from '@/lib/utils/currencyExchangeMetrics';
import { CurrencyExchangeRepository } from '@/lib/repository/currencyExchange.repository';
import { calculateRealReturn } from '@/lib/utils/realReturn';
import { findLeveragedPositionsByUser } from '@/lib/repository/leverage.repository';
import { findStakingEventsByUser } from '@/lib/repository/staking.repository';
import { collectedTransactions } from '@/lib/utils/stakingLedger';
import { enrichLeveragedPositions, summarizeLeveragedPositions } from '@/lib/utils/leverage';

const FX_TICKER = 'EURUSD';

function parseIntParam(value, fallback, min) {
  const number = parseInt(value ?? '', 10);
  return Number.isFinite(number) ? Math.max(min, number) : fallback;
}

/**
 * GET /api/dashboard/stats
 * Query: startDate, endDate (rango de snapshots), maxSnapshots (puntos de la progresión; sin él, todos), onlyProgression=1
 */
export async function GET(request) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const startDate = toValidDate(searchParams.get('startDate'));
    const endDate = toValidDate(searchParams.get('endDate'));
    const maxSnapshots = parseIntParam(searchParams.get('maxSnapshots'), 0, 0);
    const onlyProgression = searchParams.get('onlyProgression') === '1';

    const [userTransactions, stakingEvents, snapshots] = await Promise.all([
      findAllUserTransactions(auth.userId),
      findStakingEventsByUser(auth.userId),
      // Con un máximo de puntos, el recorte lo hace la consulta: no se leen los que no se van a pintar
      maxSnapshots > 0
        ? findSampledSnapshotsByUser(auth.userId, { startDate, endDate, maxItems: maxSnapshots })
        : findSnapshotsByUser(auth.userId, { startDate, endDate }).then((rows) => rows.reverse()),
    ]);

    const portfolio = buildPortfolio(userTransactions, stakingEvents);

    // Cada punto lleva el P&L realizado acumulado hasta su fecha. El valor y el coste de un
    // snapshot solo describen las posiciones abiertas: sin esto, vender dentro del periodo
    // haría desaparecer la ganancia (o la pérdida) del "rendimiento del periodo".
    const realizedByPoint = realizedGainAt(
      portfolio.realizedTrades,
      snapshots.map((snap) => snap.date)
    );

    const progression = snapshots.map((snap, index) => ({
      date: new Date(snap.date).toISOString(),
      value: snap.totalValue,
      invested: snap.totalInvested,
      netGain: snap.totalValue - snap.totalInvested,
      realizedGain: realizedByPoint[index],
    }));

    const startTime = startDate ? startDate.getTime() : null;
    const endTime = endDate ? endDate.getTime() : null;

    // Las recompensas de staking sin recoger no son todavía operaciones de la cartera
    const transactionsForChart = collectedTransactions(userTransactions, stakingEvents)
      .filter((tx) => {
        const txTime = toTime(tx.date);
        if (startTime !== null && txTime < startTime) return false;
        if (endTime !== null && txTime > endTime) return false;
        return true;
      })
      .sort((a, b) => toTime(a.date) - toTime(b.date))
      .map((tx) => ({
        date: new Date(tx.date).toISOString(),
        type: tx.type,
        ticker: tx.assetTicker,
        quantity: tx.quantity,
        pricePerUnit: tx.pricePerUnit,
        fees: tx.fees,
      }));

    const progressionMeta = {
      snapshotsReturned: progression.length,
      maxSnapshots: maxSnapshots || null,
      transactionsReturned: transactionsForChart.length,
      range: {
        startDate: startDate ? startDate.toISOString() : null,
        endDate: endDate ? endDate.toISOString() : null,
      },
    };

    if (onlyProgression) {
      return NextResponse.json({ progression, transactions: transactionsForChart, progressionMeta });
    }

    const [leveragedRows, exchanges] = await Promise.all([
      findLeveragedPositionsByUser(auth.userId),
      CurrencyExchangeRepository.getByUserId(auth.userId),
    ]);
    const tickers = [
      ...new Set([...userTransactions.map((tx) => tx.assetTicker), ...leveragedRows.map((row) => row.assetTicker)]),
      FX_TICKER,
    ];
    const assetRows = await findAssetsByTickers(tickers);

    const priceMap = {};
    const typeMap = {};
    for (const asset of assetRows) {
      priceMap[asset.ticker] = asset.currentPrice || 0;
      typeMap[asset.ticker] = asset.type || 'STOCK';
    }

    const eurUsdRate = priceMap[FX_TICKER] > 0 ? priceMap[FX_TICKER] : DEFAULT_EUR_USD_RATE;
    const usdEurRate = 1 / eurUsdRate;

    const { stats, stockDistribution, totalCurrentValue, currentInvested } = buildDashboardStats(portfolio, {
      priceMap,
      typeMap,
    });

    // Resumen de la operativa apalancada (mismo motor que /api/leverage)
    const assetMap = new Map(assetRows.map((asset) => [asset.ticker, asset]));
    const { openPositions, closedPositions } = enrichLeveragedPositions(leveragedRows, assetMap);
    const leverageSummary = summarizeLeveragedPositions(openPositions, closedPositions);

    const real = calculateRealReturn({
      transactions: userTransactions,
      exchanges,
      leveraged: leveragedRows,
      resultUsd:
        stats.netTotal + totalCurrentValue - currentInvested + leverageSummary.realizedNetPnl + leverageSummary.unrealizedNetPnl,
      eurUsd: eurUsdRate,
    });
    const fromEur = (eur) => ({ eur, usd: eur * eurUsdRate });

    if (progression.length === 0) {
      progression.push({
        date: new Date().toISOString(),
        value: totalCurrentValue,
        invested: currentInvested,
        netGain: totalCurrentValue - currentInvested,
        realizedGain: stats.netTotal,
      });
    }

    // Todas las transacciones están en USD; EUR se obtiene con el tipo EURUSD de la tabla assets
    return NextResponse.json({
      stats: {
        netTotal: { usd: stats.netTotal, eur: stats.netTotal * usdEurRate },
        invested: { usd: stats.invested, eur: stats.invested * usdEurRate },
        portfolioTotal: { usd: stats.portfolioTotal, eur: stats.portfolioTotal * usdEurRate },
        roi: stats.roi,
        avgGain: stats.avgGain,
        gainPercent: stats.gainPercent,
        winRate: stats.winRate,
        totalFees: stats.totalFees,
        closedPositions: stats.closedPositions,
        // Frente a los euros puestos de verdad, con el cambio de divisa (ver lib/utils/realReturn.js)
        real: {
          profit: fromEur(real.profitEur),
          currency: fromEur(real.currencyEur),
          contributed: fromEur(real.contributedEur),
          capital: fromEur(real.capitalEur),
          current: fromEur(real.currentEur),
          roi: real.roi,
          annualRoi: real.annualRoi,
        },
        winningTrades: portfolio.realizedTrades.filter((trade) => trade.gainLoss > 0).length,
      },
      // El nombre del activo solo es para enseñarlo: el motor de cartera trabaja con tickers
      stockDistribution: stockDistribution.map((item) => ({ ...item, name: assetMap.get(item.ticker)?.name ?? null })),
      progression,
      transactions: transactionsForChart,
      progressionMeta,
      exchangeRate: { eurUsd: eurUsdRate },
      leverage: {
        openCount: leverageSummary.openCount,
        closedCount: leverageSummary.closedCount,
        winningClosed: leverageSummary.winningClosed,
        marginInvested: { usd: leverageSummary.marginInvested, eur: leverageSummary.marginInvested * usdEurRate },
        totalExposure: { usd: leverageSummary.totalExposure, eur: leverageSummary.totalExposure * usdEurRate },
        unrealizedNetPnl: { usd: leverageSummary.unrealizedNetPnl, eur: leverageSummary.unrealizedNetPnl * usdEurRate },
        realizedNetPnl: { usd: leverageSummary.realizedNetPnl, eur: leverageSummary.realizedNetPnl * usdEurRate },
        unrealizedRoi: leverageSummary.unrealizedRoi,
        maxLiquidationProximity: leverageSummary.maxLiquidationProximity,
        positionsAtRisk: leverageSummary.positionsAtRisk,
      },
    });
  } catch (error) {
    console.error('Error fetching dashboard stats:', error);
    return jsonError('Error al obtener estadísticas del dashboard', 500);
  }
}
