'use client';

import { formatDate, formatPrice, formatSignedPercent } from '@/lib/utils/formatters';
import AssetTypeBadge from './AssetTypeBadge';
import RowMenu from './RowMenu';

/** Los mismos colores que Compra y Venta en Transacciones */
const SIDES = {
  buy: { label: 'Comprar', target: 'Comprar por debajo de', dot: 'bg-green-500', field: 'buyPrice' },
  sell: { label: 'Vender', target: 'Vender por encima de', dot: 'bg-red-500', field: 'sellPrice' },
};

/** Qué pasa con el activo, en palabras */
function describe({ price, buy, sell, signal }) {
  if (!buy && !sell) return { text: 'Sin precio de compra ni de venta', tone: 'text-zinc-500' };
  if (price === null) return { text: 'Todavía sin precio de mercado', tone: 'text-amber-300' };
  if (signal === 'BUY') return { text: '✓ En tu precio de compra', tone: 'text-green-500' };
  if (signal === 'SELL') return { text: '✓ En tu precio de venta', tone: 'text-red-400' };
  if (buy && sell) return { text: 'Entre tus dos precios', tone: 'text-zinc-300' };
  return { text: sell ? 'Por debajo de tu precio de venta' : 'Por encima de tu precio de compra', tone: 'text-zinc-300' };
}

/** Escala de precios: zona de compra, zona de venta, tus compras y el precio actual. Las cifras van debajo */
function PriceScale({ status }) {
  const { buy, sell, dot, purchases } = status;
  return (
    <div aria-hidden="true" className={`relative mb-3 h-2 rounded-full bg-zinc-800 ${purchases ? 'mt-8' : 'mt-3'}`}>
      {buy && (
        <>
          <span className="absolute inset-y-0 left-0 rounded-l-full bg-green-500/35" style={{ width: `${buy.mark}%` }} />
          <span className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 bg-green-500" style={{ left: `${buy.mark}%` }} />
        </>
      )}
      {sell && (
        <>
          <span className="absolute inset-y-0 right-0 rounded-r-full bg-red-500/35" style={{ left: `${sell.mark}%` }} />
          <span className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 bg-red-500" style={{ left: `${sell.mark}%` }} />
        </>
      )}
      {/* Por encima de la barra, para que el precio actual no las tape */}
      {purchases?.groups.map(({ mark, items }) => (
        <span
          key={mark}
          title={items.map(({ price, date }) => `Compraste a ${formatPrice(price)} el ${formatDate(date)}`).join('\n')}
          className="absolute -top-5 -translate-x-1/2"
          style={{ left: `${mark}%` }}
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-orange-400 text-[10px] font-bold leading-none tabular-nums text-zinc-950">
            {items.length > 1 && items.length}
          </span>
        </span>
      ))}
      {dot !== null && (
        <span
          className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-3 border-zinc-900 bg-white"
          style={{ left: `${dot}%` }}
        />
      )}
    </div>
  );
}

/** Leyenda de los puntos naranjas */
function Purchases({ average, count }) {
  return (
    <p className="flex items-center gap-1.5 whitespace-nowrap text-xs tabular-nums text-zinc-500">
      <span className="h-2 w-2 shrink-0 rounded-full bg-orange-400" />
      {count === 1 ? 'Compraste a' : `${count} compras · media`} {formatPrice(average)}
    </p>
  );
}

/** Un lado de la tarjeta: el precio y lo que falta, o el botón para añadirlo */
function Side({ kind, target, onAdd, className = '' }) {
  const { label, target: text, dot } = SIDES[kind];

  return (
    <div className={`min-w-0 ${className}`}>
      <div className="flex items-center gap-1.5 text-xs text-zinc-500">
        {target && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />}
        {target ? text : label}
      </div>
      {target ? (
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
          <span className="font-semibold text-white">{formatPrice(target.price)}</span>
          {target.gap !== null && (
            <span className="text-xs text-zinc-500">{target.reached ? 'alcanzado' : `a ${formatSignedPercent(target.gap, 1)}`}</span>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={onAdd}
          aria-label={`Añadir precio de ${kind === 'buy' ? 'compra' : 'venta'}`}
          className="mt-0.5 cursor-pointer text-sm text-sky-300 transition-colors hover:text-sky-200"
        >
          + Añadir precio
        </button>
      )}
    </div>
  );
}

/**
 * Watchlist en tarjetas (propuesta 7): cada activo con su precio de compra y su precio de venta.
 * @param {{ entries: Array<{ item: object, status: object }>,
 *   onEdit: (item: object, field?: 'buyPrice'|'sellPrice') => void, onDelete: (item: object) => void }} props
 *   `entries`: lo que devuelve `sortWatchlist`; `field`: el campo del formulario que recibe el foco
 */
export default function WatchlistCards({ entries, onEdit, onDelete }) {
  return (
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {entries.map(({ item, status }) => {
        const { text, tone } = describe(status);
        return (
          <li key={item.id} className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white">{item.assetTicker}</span>
                  <AssetTypeBadge type={item.type} />
                </div>
                <div className="mt-0.5 truncate text-xs text-zinc-500" title={item.name}>
                  {item.name}
                </div>
              </div>
              <div className="flex shrink-0 items-start gap-1">
                <span className="pt-0.5 font-semibold tabular-nums text-white">
                  {status.price === null ? '—' : formatPrice(status.price)}
                </span>
                <div className="-mr-2">
                  <RowMenu
                    label={`Acciones de ${item.assetTicker}`}
                    actions={{ edit: () => onEdit(item), delete: () => onDelete(item) }}
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <p className={`text-sm font-semibold ${tone}`}>{text}</p>
              {status.purchases && <Purchases {...status.purchases} />}
            </div>
            <PriceScale status={status} />
            <div className="flex items-start justify-between gap-4">
              <Side kind="buy" target={status.buy} onAdd={() => onEdit(item, SIDES.buy.field)} />
              <Side
                kind="sell"
                target={status.sell}
                onAdd={() => onEdit(item, SIDES.sell.field)}
                className="flex flex-col items-end text-right"
              />
            </div>

            {item.notes && (
              <p className="mt-3 border-t border-zinc-800 pt-3 text-sm wrap-break-word text-zinc-400">{item.notes}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
