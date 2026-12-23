/** Importe de una operación con comisiones: lo que sale de la cuenta al comprar o entra al vender */
export function amountWithFees(transaction) {
  const gross = transaction.quantity * transaction.pricePerUnit;
  const fees = transaction.fees || 0;
  return transaction.type === 'BUY' ? gross + fees : gross - fees;
}

/**
 * Total comprado y vendido (con comisiones) de una lista de operaciones.
 * @param {Array<object>} transactions
 * @returns {{ bought: number, sold: number }}
 */
export function transactionTotals(transactions) {
  let bought = 0;
  let sold = 0;

  for (const transaction of transactions) {
    if (transaction.type === 'BUY') bought += amountWithFees(transaction);
    else if (transaction.type === 'SELL') sold += amountWithFees(transaction);
  }

  return { bought, sold };
}
