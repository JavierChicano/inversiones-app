'use client';

import { useMemo, useState } from 'react';
import Amount from '../Amount';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import { formatSignedCurrency, formatSignedPercent } from '@/lib/utils/formatters';
import { layoutPositionBars } from './positionLayout';

const HEIGHT = 60;

const toneOf = (value) => (value > 0 ? 'text-green-500' : value < 0 ? 'text-red-500' : 'text-zinc-300');

/**
 * Una barra por posición abierta con lo que gana o pierde (propuesta 3.6). El hueco es siempre el
 * mismo: con más posiciones las barras son más finas. El activo y su cifra salen al pasar el ratón,
 * al tocar o con las flechas del teclado, en una etiqueta flotante que no mueve nada.
 *
 * @param {{ positions: Array<{ ticker: string, gainLoss: number, gainLossPercent: number }>, eurUsd: number }} props
 *   los resultados llegan en USD
 */
export default function PositionBars({ positions, eurUsd }) {
  const { currency, fromUsd } = useMainCurrency();
  const [active, setActive] = useState(null);
  const { zero, bars } = useMemo(() => layoutPositionBars(positions, HEIGHT), [positions]);

  const winning = positions.filter((position) => position.gainLoss > 0).length;
  const current = active === null ? null : bars[active];
  const resultText = (position) => formatSignedCurrency(fromUsd(position.gainLoss, eurUsd), currency);

  const selectAt = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * bars.length);
    setActive(Math.max(0, Math.min(bars.length - 1, index)));
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') return setActive(null);
    const last = bars.length - 1;
    const next = {
      ArrowLeft: Math.max(0, (active ?? 0) - 1),
      ArrowRight: Math.min(last, (active ?? -1) + 1),
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  };

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 whitespace-nowrap">
        <h4 className="text-sm font-medium text-zinc-400">Resultado por posición</h4>
        <span className="text-xs tabular-nums text-zinc-500">
          <strong className="font-semibold text-white">
            {winning} de {positions.length}
          </strong>{' '}
          en positivo
        </span>
      </div>

      {bars.length === 0 ? (
        <p className="mt-2 flex items-center text-sm text-zinc-500" style={{ height: HEIGHT }}>
          Sin posiciones abiertas
        </p>
      ) : (
        <div
          role="group"
          tabIndex={0}
          aria-label="Resultado por posición, de la que más gana a la que más pierde. Flechas para recorrerlas"
          className="relative mt-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-[#338ced] focus-visible:ring-offset-4 focus-visible:ring-offset-zinc-950"
          style={{ height: HEIGHT }}
          onPointerMove={selectAt}
          onPointerDown={selectAt}
          onPointerLeave={() => setActive(null)}
          onFocus={(event) => event.currentTarget.matches(':focus-visible') && setActive((index) => index ?? 0)}
          onBlur={() => setActive(null)}
          onKeyDown={onKeyDown}
        >
          <div className="absolute inset-x-0 h-px bg-zinc-600" style={{ top: zero }} aria-hidden="true" />
          <div className="flex h-full" aria-hidden="true">
            {bars.map(({ position, top, height }, index) => (
              <div key={position.ticker} className="relative min-w-0 flex-1">
                <div
                  className={`absolute inset-x-[10%] mx-auto max-w-6.5 rounded-xs transition-opacity ${
                    position.gainLoss > 0 ? 'bg-green-500' : 'bg-red-500'
                  } ${active !== null && active !== index ? 'opacity-40' : ''}`}
                  style={{ top, height }}
                />
              </div>
            ))}
          </div>

          {current && (
            <div
              role="status"
              className="pointer-events-none absolute bottom-full z-20 mb-1.5 whitespace-nowrap rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs tabular-nums shadow-lg"
              // La etiqueta se alinea con el lado del hueco en el que está la barra: no se sale de la tarjeta
              style={
                active < bars.length / 2
                  ? { left: `${(active / bars.length) * 100}%` }
                  : { right: `${((bars.length - 1 - active) / bars.length) * 100}%` }
              }
            >
              <strong className="font-semibold text-white">{current.position.ticker}</strong>{' '}
              <Amount className={`font-semibold ${toneOf(current.position.gainLoss)}`}>{resultText(current.position)}</Amount>{' '}
              <span className="text-zinc-400">{formatSignedPercent(current.position.gainLossPercent)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
