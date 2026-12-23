'use client';

import Amount from '../Amount';
import { formatUsd } from '@/lib/utils/formatters';
import { transactionTotals } from '@/lib/utils/transactionTotals';

export const NO_FILTERS = { type: 'all', assetType: 'all', ticker: '', from: '', to: '' };

const OPERATIONS = [
  { value: 'all', label: 'Todas' },
  { value: 'BUY', label: 'Compras' },
  { value: 'SELL', label: 'Ventas' },
];

const FIELD =
  'h-9 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 text-sm text-white scheme-dark placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500';

/**
 * Filtros de Transacciones, siempre a la vista, con el resumen de lo filtrado a la derecha.
 * «Limpiar» guarda su sitio aunque no haya filtros: al aparecer no mueve el resto.
 *
 * @param {{ filters: typeof NO_FILTERS, onChange: (filters: typeof NO_FILTERS) => void,
 *   transactions: Array<object> }} props - `transactions`: las que pasan el filtro
 */
export default function TransactionFilters({ filters, onChange, transactions }) {
  const set = (name) => (event) => onChange({ ...filters, [name]: event.target.value });
  const active = Object.keys(NO_FILTERS).some((name) => filters[name] !== NO_FILTERS[name]);
  const { bought, sold } = transactionTotals(transactions);

  return (
    <section aria-label="Filtros" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="grid w-full grid-cols-2 items-center gap-2 md:flex md:w-auto md:flex-wrap">
        <div
          role="radiogroup"
          aria-label="Operación"
          className="col-span-2 flex h-9 shrink-0 rounded-full border border-zinc-700/80 p-0.5"
        >
          {OPERATIONS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={filters.type === value}
              onClick={() => onChange({ ...filters, type: value })}
              className={`flex-1 cursor-pointer whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-300 ${
                filters.type === value ? 'sky-selected' : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select aria-label="Tipo de activo" value={filters.assetType} onChange={set('assetType')} className={`${FIELD} md:w-32`}>
          <option value="all">Todo tipo</option>
          <option value="STOCK">Acciones</option>
          <option value="CRYPTO">Cripto</option>
        </select>

        <input
          type="text"
          aria-label="Ticker"
          value={filters.ticker}
          onChange={set('ticker')}
          placeholder="Ticker"
          className={`${FIELD} md:w-24`}
        />

        <label className="flex items-center gap-2 text-sm text-zinc-400">
          <span className="w-10 shrink-0 md:w-auto">Desde</span>
          <input type="date" value={filters.from} onChange={set('from')} className={`${FIELD} min-w-0 max-md:px-1.5 md:w-36`} />
        </label>
        <label className="flex items-center gap-2 text-sm text-zinc-400">
          <span className="w-10 shrink-0 md:w-auto">Hasta</span>
          <input type="date" value={filters.to} onChange={set('to')} className={`${FIELD} min-w-0 max-md:px-1.5 md:w-36`} />
        </label>
      </div>

      <div className="flex flex-1 items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onChange(NO_FILTERS)}
          className={`text-sm text-zinc-400 transition-colors hover:text-white max-md:order-last ${active ? '' : 'invisible'}`}
        >
          Limpiar
        </button>
        <p role="status" className="text-sm tabular-nums text-zinc-400 md:text-right">
          <span className="whitespace-nowrap">
            {transactions.length} {transactions.length === 1 ? 'operación' : 'operaciones'}
          </span>{' '}
          ·{' '}
          <span className="whitespace-nowrap">
            comprado <Amount className="font-semibold text-green-500">{formatUsd(bought)}</Amount>
          </span>{' '}
          ·{' '}
          <span className="whitespace-nowrap">
            vendido <Amount className="font-semibold text-red-500">{formatUsd(sold)}</Amount>
          </span>
        </p>
      </div>
    </section>
  );
}
