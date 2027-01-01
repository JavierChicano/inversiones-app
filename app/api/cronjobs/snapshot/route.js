import { NextResponse } from 'next/server';
import { isCronRequest } from '@/lib/auth/request';
import { findAllAssets, setAssetsActive } from '@/lib/repository/asset.repository';
import { findAllTransactions } from '@/lib/repository/transaction.repository';
import { findAllStakingEvents } from '@/lib/repository/staking.repository';
import { findAllWatchlistTickers } from '@/lib/repository/watchlist.repository';
import { findAllOpenLeveragedTickers } from '@/lib/repository/leverage.repository';
import { findAllUserIds } from '@/lib/repository/user.repository';
import { createSnapshots } from '@/lib/repository/portfolio.repository';
import { jsonError } from '@/lib/api/http';
import { purgeStaleRateLimits } from '@/lib/rateLimit';
import { deleteExpiredRevokedTokens } from '@/lib/repository/session.repository';
import { buildPortfolio, getOpenTickers, summarizeOpenPositions } from '@/lib/utils/portfolio';

const FX_TICKER = 'EURUSD';

export const maxDuration = 60;

/**
 * POST /api/cronjobs/snapshot (protegido con CRON_SECRET)
 *  1. Activa/desactiva assets según haya posiciones abiertas (contado o apalancadas) o estén en alguna watchlist.
 *  2. Guarda un snapshot (valor e invertido) de la cartera de cada usuario, con el mismo
 *     método de valoración que el dashboard.
 */
export async function POST(request) {
  try {
    if (!isCronRequest(request)) {
      return jsonError('No autorizado', 401);
    }

    console.log('=== Cron Job: Snapshot y Sanitización ===');

    // Limpieza de tablas auxiliares (contadores de intentos de ventanas ya cerradas y revocaciones
    // de tokens caducados). Es mantenimiento: si falla, el snapshot sigue adelante.
    try {
      await Promise.all([purgeStaleRateLimits(), deleteExpiredRevokedTokens()]);
    } catch (error) {
      console.error('No se pudieron limpiar las tablas auxiliares:', error);
    }

    const now = new Date();
    const [allTransactions, allStakingEvents, watchlistTickers, leveragedTickers, allAssets, userIds] = await Promise.all([
      findAllTransactions(),
      findAllStakingEvents(),
      findAllWatchlistTickers(),
      findAllOpenLeveragedTickers(),
      findAllAssets(),
      findAllUserIds(),
    ]);

    // Cartera de cada usuario por separado (mismo motor que el dashboard)
    const transactionsByUser = new Map();
    for (const tx of allTransactions) {
      if (!transactionsByUser.has(tx.userId)) transactionsByUser.set(tx.userId, []);
      transactionsByUser.get(tx.userId).push(tx);
    }

    const stakingEventsByUser = Map.groupBy(allStakingEvents, (event) => event.userId);

    const portfolioByUser = new Map();
    for (const [userId, userTransactions] of transactionsByUser) {
      portfolioByUser.set(userId, buildPortfolio(userTransactions, stakingEventsByUser.get(userId)));
    }

    // 1. Estado de assets: siguen activos los que algún usuario tiene abiertos. Se decide usuario a
    // usuario: sumando las tenencias de todos, un saldo negativo de uno (datos antiguos con ventas
    // de más) anulaba la posición real de otro y el asset dejaba de actualizarse para ambos.
    const tickersToKeepActive = new Set([FX_TICKER]);
    for (const portfolio of portfolioByUser.values()) {
      for (const ticker of getOpenTickers(portfolio)) {
        tickersToKeepActive.add(String(ticker).trim());
      }
    }
    for (const ticker of watchlistTickers) {
      tickersToKeepActive.add(String(ticker).trim());
    }
    // Las posiciones apalancadas abiertas necesitan precio para valorar P&L y riesgo de liquidación
    for (const ticker of leveragedTickers) {
      tickersToKeepActive.add(String(ticker).trim());
    }

    const tickersToDeactivate = allAssets
      .filter((asset) => !tickersToKeepActive.has(asset.ticker) && asset.isActive !== false)
      .map((asset) => asset.ticker);
    const tickersToActivate = allAssets
      .filter((asset) => tickersToKeepActive.has(asset.ticker) && asset.isActive === false)
      .map((asset) => asset.ticker);

    await setAssetsActive(tickersToDeactivate, false);
    await setAssetsActive(tickersToActivate, true);

    console.log(`Assets desactivados: ${tickersToDeactivate.length} [${tickersToDeactivate.join(', ')}]`);
    console.log(`Assets reactivados: ${tickersToActivate.length} [${tickersToActivate.join(', ')}]`);

    if (userIds.length === 0) {
      return NextResponse.json({
        success: true,
        message: 'Gestión de assets completada, no hay usuarios para snapshots',
        assetsDeactivated: tickersToDeactivate.length,
        assetsActivated: tickersToActivate.length,
        snapshots: 0,
      });
    }

    // 2. Snapshots por usuario
    const priceMap = {};
    for (const asset of allAssets) {
      priceMap[asset.ticker] = asset.currentPrice || 0;
    }

    const snapshotResults = [];
    const rowsToInsert = [];

    for (const userId of userIds) {
      const userTransactions = transactionsByUser.get(userId);
      if (!userTransactions || userTransactions.length === 0) {
        snapshotResults.push({ userId, success: false, reason: 'no_transactions' });
        continue;
      }

      const portfolio = portfolioByUser.get(userId);
      const { totalCurrentValue, currentInvested } = summarizeOpenPositions(portfolio, { priceMap, now });

      rowsToInsert.push({ userId, date: now, totalInvested: currentInvested, totalValue: totalCurrentValue });
      snapshotResults.push({ userId, success: true, totalValue: totalCurrentValue, totalInvested: currentInvested });
    }

    try {
      await createSnapshots(rowsToInsert);
    } catch (error) {
      // Sin snapshots guardados el cron ha fallado: se responde 500 para que el workflow lo marque
      console.error('Error guardando snapshots:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'No se pudieron guardar los snapshots',
          details: error.message,
          assetsDeactivated: tickersToDeactivate.length,
          assetsActivated: tickersToActivate.length,
          snapshots: 0,
        },
        { status: 500 }
      );
    }

    const successfulSnapshots = snapshotResults.filter((result) => result.success);
    console.log(`Snapshots creados: ${successfulSnapshots.length}/${userIds.length}`);
    console.log('======================================');

    return NextResponse.json({
      success: true,
      message: `Proceso completado: ${tickersToDeactivate.length} assets desactivados, ${successfulSnapshots.length} snapshots creados`,
      assetsDeactivated: tickersToDeactivate.length,
      deactivatedTickers: tickersToDeactivate,
      assetsActivated: tickersToActivate.length,
      snapshots: successfulSnapshots.length,
      snapshotDetails: snapshotResults,
    });
  } catch (error) {
    console.error('Error en snapshot:', error);
    return NextResponse.json({ error: 'Error en proceso de snapshot', details: error.message }, { status: 500 });
  }
}
