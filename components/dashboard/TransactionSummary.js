import Amount from '../Amount';
import { formatSignedCurrency, formatUsd } from '@/lib/utils/formatters';
import { transactionTotals } from '@/lib/utils/transactionTotals';

function Figure({ label, hint, tone = 'text-white', children }) {
  return (
    <div>
      <dt className="text-sm font-medium text-zinc-400">{label}</dt>
      <dd className={`mt-0.5 whitespace-nowrap text-lg font-bold tabular-nums ${tone}`}><Amount>{children}</Amount></dd>
      <dd className="mt-0.5 min-h-4 text-xs tabular-nums text-zinc-500">{hint}</dd>
    </div>
  );
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/** Resumen de las operaciones que pasan el filtro */
export default function TransactionSummary({ transactions }) {
  const { bought, sold, fees, gainLoss, buyCount, sellCount, winningSells } = transactionTotals(transactions);
  const tone = gainLoss > 0 ? 'text-emerald-300' : gainLoss < 0 ? 'text-red-400' : undefined;

  return (
    <dl aria-label="Resumen de operaciones" className="grid grid-cols-2 gap-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 md:grid-cols-4 md:px-6 md:py-5">
      <Figure label="Comprado" hint={plural(buyCount, 'compra', 'compras')}>{formatUsd(bought)}</Figure>
      <Figure label="Vendido" hint={plural(sellCount, 'venta', 'ventas')}>{formatUsd(sold)}</Figure>
      <Figure label="Resultado de las ventas" hint={sellCount > 0 ? `${winningSells} de ${sellCount} con ganancia` : ''} tone={tone}>
        {formatSignedCurrency(gainLoss, 'USD')}
      </Figure>
      <Figure label="Comisiones">{formatUsd(fees)}</Figure>
    </dl>
  );
}
