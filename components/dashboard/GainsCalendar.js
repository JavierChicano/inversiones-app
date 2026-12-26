'use client';

import Amount from '../Amount';
import { formatSignedCurrency } from '@/lib/utils/formatters';

const CELL = 'min-h-[4.25rem] rounded-lg px-2.5 py-2 text-left text-xs';
const monthName = (key) => new Date(`${key}-15T12:00:00`).toLocaleDateString('es-ES', { month: 'short' });

/**
 * Lo ganado o perdido cada mes. Cuanto más intenso el color, mayor el importe. Pulsar en un mes lo
 * selecciona, y volver a pulsarlo lo suelta.
 *
 * @param {{ years: ReturnType<typeof import('@/lib/utils/closedAnalysis').gainsCalendar>, selected: string|null,
 *   onSelect: (key: string|null) => void, fromEur: (eur: number) => number, currency: 'EUR'|'USD' }} props -
 *   `selected`: 'YYYY-MM'
 */
export default function GainsCalendar({ years, selected, onSelect, fromEur, currency }) {
  const max = Math.max(...years.flatMap(({ months }) => months.map(({ gainLoss }) => Math.abs(gainLoss))));
  const signed = (eur, options) => formatSignedCurrency(fromEur(eur), currency, options);

  return (
    <section aria-label="Mes a mes" className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-lg font-semibold text-white">Mes a mes</h3>
        <p className="text-sm text-zinc-500">Pulsa en un mes para ver solo sus cierres</p>
      </div>

      <div className="space-y-3">
        {years.map(({ year, gainLoss, months }) => (
          <div key={year} className="grid items-center gap-x-3 gap-y-2 lg:grid-cols-[6.5rem_minmax(0,1fr)]">
            <div className="flex items-baseline justify-between lg:block">
              <div className="font-semibold text-white">{year}</div>
              <div className={`text-sm tabular-nums ${gainLoss >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                <Amount>{signed(gainLoss)}</Amount>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 xl:grid-cols-12">
              {months.map(({ key, gainLoss: result, count }) =>
                count === 0 ? (
                  <div key={key} className={`${CELL} border border-zinc-800 text-zinc-500`}>
                    {monthName(key)}
                    <div className="text-zinc-700">—</div>
                  </div>
                ) : (
                  <button
                    key={key}
                    type="button"
                    data-month={key}
                    aria-pressed={selected === key}
                    onClick={() => onSelect(selected === key ? null : key)}
                    style={{ backgroundColor: `rgb(${result >= 0 ? '34 197 94' : '239 68 68'} / ${0.1 + 0.4 * (max > 0 ? Math.abs(result) / max : 0)})` }}
                    className={`${CELL} cursor-pointer text-zinc-300 ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-300 ${
                      selected === key ? 'ring-2 ring-white' : 'hover:ring-1 hover:ring-zinc-400'
                    }`}
                  >
                    {monthName(key)}
                    <div className="whitespace-nowrap text-sm font-semibold tabular-nums text-white">
                      <Amount>{signed(result, { decimals: 0 })}</Amount>
                    </div>
                    <div className="whitespace-nowrap text-[11px]">{count} {count === 1 ? 'cierre' : 'cierres'}</div>
                  </button>
                )
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
