'use client';

import { useMemo, useState } from 'react';
import Amount from '../Amount';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import { formatCurrency, formatPercent } from '@/lib/utils/formatters';
import { buildSlices } from './allocationSlices';

const RADIUS = 40;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** Separación entre porciones, en unidades del dibujo (100 × 100) */
const GAP = 1.6;

const TYPES = [
  { key: 'STOCK', label: 'Acciones', color: '#338ced' },
  { key: 'CRYPTO', label: 'Cripto', color: '#e76624' },
];

/**
 * Reparto de la cartera por valor actual: anillo, leyenda con porcentajes y barra acciones/cripto
 * (propuestas 3.2 y 3.6). Es una sección de la tarjeta del resumen, no una tarjeta. Al señalar una
 * porción, o su línea de la leyenda, el centro del anillo enseña su nombre, su peso y su valor.
 *
 * @param {{ data: Array<{ ticker: string, type: string, currentValue: number }>, exchangeRate: number }} props
 *   los valores llegan en USD
 */
export default function StockDistributionChart({ data = [], exchangeRate = 1.1 }) {
  const { currency, fromUsd } = useMainCurrency();
  const [activeName, setActiveName] = useState(null);

  const total = data.reduce((sum, item) => sum + item.currentValue, 0);
  const slices = useMemo(() => buildSlices(data), [data]);

  if (!(total > 0)) {
    return <p className="flex h-full min-h-32 items-center justify-center text-sm text-zinc-500">Reparto sin datos</p>;
  }

  const percentOf = (value) => (value / total) * 100;
  const active = slices.find((slice) => slice.name === activeName);
  const highlight = (name) => ({ onPointerEnter: () => setActiveName(name), onPointerLeave: () => setActiveName(null) });

  const arcs = slices.map((slice, index) => ({
    ...slice,
    start: (slices.slice(0, index).reduce((sum, item) => sum + item.value, 0) / total) * CIRCUMFERENCE,
    length: (slice.value / total) * CIRCUMFERENCE,
  }));
  // Leyenda de mayor a menor, con "Otros" siempre al final
  const legend = [...slices].sort((a, b) => Number(a.isOthers) - Number(b.isOthers) || b.value - a.value);
  const types = TYPES.map((type) => ({
    ...type,
    value: data.filter((item) => item.type === type.key).reduce((sum, item) => sum + item.currentValue, 0),
  }));

  return (
    <section aria-label="Reparto por valor actual" className="flex h-full flex-col justify-between gap-3">
      <div className="flex flex-1 items-center justify-center gap-4 @min-[1080px]:gap-5">
        <div className="relative size-36 shrink-0 @min-[840px]:size-28 @min-[1080px]:size-37.5">
          <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
            {arcs.map((arc) => {
              const visible = slices.length > 1 ? Math.max(0.4, arc.length - GAP) : arc.length;
              return (
                <circle
                  key={arc.name}
                  cx="50"
                  cy="50"
                  r={RADIUS}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth="15"
                  strokeDasharray={`${visible} ${CIRCUMFERENCE - visible}`}
                  strokeDashoffset={-arc.start}
                  className="transition-opacity"
                  opacity={active && active.name !== arc.name ? 0.3 : 1}
                  {...highlight(arc.name)}
                />
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-tight tabular-nums">
            {active ? (
              <>
                <span className="text-xs font-semibold text-white">{active.name}</span>
                <span className="text-xs text-zinc-300">{formatPercent(percentOf(active.value), 1)}</span>
                <Amount className="text-[10px] text-zinc-400">
                  {formatCurrency(fromUsd(active.value, exchangeRate), currency, { decimals: 0 })}
                </Amount>
              </>
            ) : (
              <>
                <span className="text-2xl font-bold text-white">{data.length}</span>
                <span className="text-[11px] text-zinc-400">{data.length === 1 ? 'posición' : 'posiciones'}</span>
              </>
            )}
          </div>
        </div>

        <ul className={`text-xs ${legend.length > 6 ? '@min-[1340px]:columns-2 @min-[1340px]:gap-x-4.5' : ''}`}>
          {legend.map((slice) => (
            <li
              key={slice.name}
              className={`flex break-inside-avoid items-center gap-2 whitespace-nowrap ${legend.length > 6 ? 'py-px @min-[1340px]:py-1' : 'py-1'}`}
              {...highlight(slice.name)}
            >
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
              <span className="text-zinc-400">{slice.name}</span>
              <strong className="ml-auto pl-2 font-semibold tabular-nums text-white">{formatPercent(percentOf(slice.value), 1)}</strong>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <div className="flex h-1.5 gap-0.5" aria-hidden="true">
          {types
            .filter((type) => type.value > 0)
            .map((type) => (
              <span
                key={type.key}
                className="min-w-2 basis-0 rounded-full"
                style={{ backgroundColor: type.color, flexGrow: type.value / total }}
              />
            ))}
        </div>
        <ul aria-label="Acciones frente a cripto" className="mt-1.5 flex justify-between gap-4 text-xs tabular-nums text-zinc-500">
          {types.map((type) => (
            <li key={type.key} className="whitespace-nowrap">
              {type.label} <strong className="font-semibold text-white">{formatPercent(percentOf(type.value), 1)}</strong>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
