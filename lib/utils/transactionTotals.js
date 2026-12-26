/** Importe de una operación con comisiones: lo que sale de la cuenta al comprar o entra al vender */
export function amountWithFees(transaction) {
  const gross = transaction.quantity * transaction.pricePerUnit;
  const fees = transaction.fees || 0;
  return transaction.type === 'BUY' ? gross + fees : gross - fees;
}

/** Recompensa de staking: entra en cartera como una compra a coste 0 */
export const isStakingReward = (transaction) => transaction.type === 'BUY' && Number(transaction.pricePerUnit) === 0;

/**
 * Totales de una lista de operaciones: comprado y vendido (con comisiones), comisiones y lo ganado o
 * perdido con las ventas. Las recompensas de staking no cuentan como compras.
 * @param {Array<object>} transactions
 * @returns {{ bought: number, sold: number, fees: number, gainLoss: number, buyCount: number,
 *   sellCount: number, winningSells: number }}
 */
export function transactionTotals(transactions) {
  const totals = { bought: 0, sold: 0, fees: 0, gainLoss: 0, buyCount: 0, sellCount: 0, winningSells: 0 };

  for (const transaction of transactions) {
    totals.fees += transaction.fees || 0;
    if (transaction.type === 'BUY') {
      totals.bought += amountWithFees(transaction);
      if (!isStakingReward(transaction)) totals.buyCount += 1;
    } else if (transaction.type === 'SELL') {
      totals.sold += amountWithFees(transaction);
      totals.gainLoss += transaction.gainLoss || 0;
      totals.sellCount += 1;
      if (transaction.gainLoss > 0) totals.winningSells += 1;
    }
  }

  return totals;
}
