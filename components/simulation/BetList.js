'use client';

import { useState } from 'react';
import { formatPrice, formatSignedPercent } from '@/lib/utils/formatters';
import { AssetKindBadge, ConvictionMeter, TradingViewLink } from './BetMarks';
import { isInFavor, trackScale } from './priceTrack';
import {
  CARRIED_CLASS,
  DIRECTION_LABEL,
  EXIT_LABEL,
  carriedLabel,
  directionClass,
  entryLabel,
  formatShortWeekday,
  formatWeekday,
  formatWeight,
  hasDividend,
  toneClass,
} from './simulationText';

/** Color del fondo de la tarjeta: el aro que separa las marcas de la línea */
const RING = '#131315';
const LONG_COLOR = '#10b981';
const SHORT_COLOR = '#f43f5e';

const isShort = (bet) => bet.direction === 'SHORT';
const hasOrders = (bet) => Boolean(bet.entryLimit) || bet.target !== null || bet.stop !== null;

/** Reparto de la cartera: un tramo por apuesta, del ancho de su peso; verde si es largo y rojo si es corto */
function AllocationBar({ bets }) {
  const total = bets.reduce((sum, bet) => sum + bet.weight, 0) || 100;
  const shorts = (bets.filter(isShort).reduce((sum, bet) => sum + bet.weight, 0) / total) * 100;

  return (
    <div>
      <div aria-hidden="true" className="flex h-1.5 gap-0.5">
        {bets.map((bet) => (
          <span
            key={bet.ticker}
            title={`${bet.ticker} · ${DIRECTION_LABEL[bet.direction].toLowerCase()} · ${formatWeight(bet.weight)}`}
            className="min-w-[3px] rounded-[2px]"
            style={{ flex: bet.weight, backgroundColor: isShort(bet) ? SHORT_COLOR : LONG_COLOR }}
          />
        ))}
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-zinc-500">
        {shorts > 0 && shorts < 100 ? (
          <>
            <Swatch color={LONG_COLOR} />
            {formatWeight(100 - shorts)} largo ·
            <Swatch color={SHORT_COLOR} />
            {formatWeight(shorts)} corto
          </>
        ) : (
          <>
            <Swatch color={shorts > 0 ? SHORT_COLOR : LONG_COLOR} />
            Todo en {shorts > 0 ? 'corto' : 'largo'}
          </>
        )}
        <span>· {bets.length === 1 ? '1 apuesta' : `${bets.length} apuestas`}</span>
      </p>
    </div>
  );
}

function Swatch({ color }) {
  return <span aria-hidden="true" className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: color }} />;
}

/** Extremo del recorrido: el precio del stop o del objetivo, o qué hay en su lugar */
function TrackEnd({ label, value, right = false }) {
  return (
    <span className={`flex flex-col whitespace-nowrap text-[11px] leading-tight tabular-nums text-zinc-300 ${right ? 'items-end' : ''}`}>
      <span className="text-[10px] text-zinc-500">{label}</span>
      {value}
    </span>
  );
}

const TONE = { neutral: '#fafafa', good: '#34d399', bad: '#fb7185' };

/**
 * Recorrido de precio de una apuesta (ver priceTrack.js): stop a la izquierda, objetivo a la
 * derecha y un punto donde está el precio.
 *  - Antes de empezar la semana, el punto es el último precio y un rombo marca la entrada fijada.
 *  - Con la semana en curso, una raya marca el precio al que entró y el tramo hasta el punto va en
 *    verde si gana y en rojo si pierde. Si aún no ha entrado, el punto va hueco.
 * @param {{ bet: object, base: number, price: number, entered?: number|null, waiting?: boolean, dimmed?: boolean }} props
 *   `base`: referencia de la escala; `price`: dónde va el punto; `entered`: precio al que entró
 */
function PriceTrack({ bet, base, price, entered = null, waiting = false, dimmed = false }) {
  const pendingEntry = entered === null && bet.entryLimit ? bet.entryLimit : null;
  const scale = trackScale(bet, base, [price, pendingEntry, entered]);
  const here = scale.at(price);
  const from = entered === null ? null : scale.at(entered);
  const tone = entered === null ? 'neutral' : isInFavor(bet, entered, price) ? 'good' : 'bad';

  const mask =
    !scale.hasStop && !scale.hasTarget
      ? 'linear-gradient(to right, transparent, #000 22%, #000 78%, transparent)'
      : !scale.hasStop
        ? 'linear-gradient(to right, transparent, #000 30%)'
        : !scale.hasTarget
          ? 'linear-gradient(to left, transparent, #000 30%)'
          : undefined;
  // El rótulo del precio no se sale por los lados
  const labelStyle = here < 14 ? { left: 0 } : here > 86 ? { right: 0 } : { left: `${here}%`, transform: 'translateX(-50%)' };
  const edge = (value) => formatSignedPercent(value, 0);

  return (
    <div className={`mt-1 grid grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-2.5 ${dimmed ? 'opacity-60' : ''}`}>
      {scale.hasStop ? <TrackEnd label="stop" value={formatPrice(bet.stop)} /> : <TrackEnd label={scale.isFree ? edge(scale.edges.left) : 'sin stop'} />}

      <div className="relative pt-3.5">
        <span className="absolute top-0 whitespace-nowrap text-[11px] font-semibold leading-none tabular-nums text-zinc-100" style={labelStyle}>
          {formatPrice(price)}
        </span>
        <span className="relative block h-3.5">
          <span className="absolute inset-x-0 top-1.5 h-0.5 rounded-full bg-zinc-700" style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined} />
          {from !== null && (
            <span
              className="absolute top-[4.5px] h-[5px] rounded-full"
              style={{ left: `${Math.min(from, here)}%`, width: `${Math.abs(here - from)}%`, backgroundColor: TONE[tone], opacity: 0.55 }}
            />
          )}
          {scale.hasStop && <span title={`Stop: ${formatPrice(bet.stop)}`} className="absolute left-0 top-px h-3 w-[3px] rounded-full bg-rose-400" />}
          {scale.hasTarget && <span title={`Objetivo: ${formatPrice(bet.target)}`} className="absolute right-0 top-px h-3 w-[3px] rounded-full bg-emerald-400" />}
          {pendingEntry !== null && (
            <span
              title={
                entryIsCap(bet, price)
                  ? `Tope de entrada: ${formatPrice(pendingEntry)}. El precio ya está mejor, así que entra en la apertura salvo que abra más allá`
                  : `Entrada fijada: espera a que el precio llegue a ${formatPrice(pendingEntry)}`
              }
              // Un tope que el precio ya cumple va atenuado: no es un sitio al que haya que llegar
              className={`absolute top-[3px] -ml-1 h-2 w-2 rotate-45 rounded-[1px] border-2 border-sky-300 ${entryIsCap(bet, price) ? 'opacity-45' : ''}`}
              style={{ left: `${scale.at(pendingEntry)}%`, backgroundColor: RING }}
            />
          )}
          {from !== null && <span title={`${entryLabel(bet)}: ${formatPrice(entered)}`} className="absolute top-px -ml-px h-3 w-0.5 rounded-full bg-zinc-300" style={{ left: `${from}%` }} />}
          <span
            title={`${entered === null ? 'Último precio' : 'Precio'}: ${formatPrice(price)}`}
            className="absolute top-0.5 -ml-[5px] h-2.5 w-2.5 rounded-full"
            style={{
              left: `${here}%`,
              backgroundColor: waiting ? RING : TONE[tone],
              boxShadow: waiting ? `inset 0 0 0 2px #a1a1aa, 0 0 0 2px ${RING}` : `0 0 0 2px ${RING}`,
            }}
          />
        </span>
      </div>

      {scale.hasTarget ? (
        <TrackEnd label="objetivo" value={formatPrice(bet.target)} right />
      ) : (
        <TrackEnd label={scale.isFree ? edge(scale.edges.right) : 'sin objetivo'} right />
      )}
    </div>
  );
}

const CHIP = 'shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold';
const EXIT_CHIP = { stop: 'bg-rose-400/15 text-rose-300', target: 'bg-emerald-400/15 text-emerald-300' };

/** Distancia de un precio fijado a otro de referencia: "+2,00 %" */
const distance = (level, price) => formatSignedPercent((level / price - 1) * 100);

/**
 * Una entrada fijada es un precio máximo de compra (o mínimo de venta, en un corto), no un precio
 * al que haya que llegar. Si el activo ya cotiza mejor que eso, la orden no espera a nada: entra en
 * la apertura, y el precio fijado solo es un tope por si abre con un hueco en contra.
 */
const entryIsCap = (bet, price) => Boolean(bet.entryLimit) && isInFavor(bet, price, bet.entryLimit);

/** Las órdenes de la apuesta con su precio y, si hay referencia, a qué distancia quedan de ella */
function orderList(bet, reference = null) {
  const item = (name, level) => `${name} ${formatPrice(level)}${reference ? ` (${distance(level, reference)})` : ''}`;
  const entry = !bet.entryLimit
    ? null
    : !reference
      ? item('entrada fijada', bet.entryLimit)
      : entryIsCap(bet, reference)
        ? `entra en la apertura, con tope en ${formatPrice(bet.entryLimit)}`
        : item('espera a', bet.entryLimit);
  return [entry, bet.target !== null && item('objetivo', bet.target), bet.stop !== null && item('stop', bet.stop)].filter(Boolean);
}

/** Lo que se despliega al pulsar una apuesta: las cifras exactas y la tesis */
function BetDetail({ bet, reference, hasPrices, settled }) {
  const orders = orderList(bet, hasPrices ? null : reference);
  const last = settled ? 'cierre' : 'último';

  return (
    <div className="mt-2 space-y-1.5">
      {hasPrices ? (
        <>
          <p className="text-xs tabular-nums text-zinc-500">
            {bet.filled === false
              ? settled
                ? `Sin entrar: el precio no llegó a ${formatPrice(bet.entryLimit)}, así que ese dinero se quedó sin invertir. Cierre ${formatPrice(bet.close)}`
                : `Sin entrar: el precio no ha llegado a ${formatPrice(bet.entryLimit)}, así que ese dinero está sin invertir. Último ${formatPrice(bet.close)}`
              : `${entryLabel(bet)} ${formatPrice(bet.entry)} · ${last} ${formatPrice(bet.close)}`}{' '}
            · rango {formatPrice(bet.low)} – {formatPrice(bet.high)}
            {orders.length > 0 && bet.filled !== false && ` · ${orders.join(' · ')}`}
          </p>
          {bet.exitReason && (
            <p className="text-xs tabular-nums text-zinc-400">
              {EXIT_LABEL[bet.exitReason]} ejecutado a {formatPrice(bet.exit)}
              {bet.exitDate && ` el ${formatWeekday(bet.exitDate)}`}: cerrada en {formatSignedPercent(bet.grossPct)} antes de comisiones. Sin esa orden{' '}
              {settled ? 'habría acabado' : 'iría'} en {formatSignedPercent(bet.withoutExitPct)}
            </p>
          )}
          {hasDividend(bet) && (
            <p className="text-xs tabular-nums text-zinc-400">
              {bet.dividendPct > 0 ? 'Cobró' : 'Pagó'} dividendo: {formatSignedPercent(bet.dividendPct)}, ya incluido en el resultado
            </p>
          )}
          {bet.orderPending && (
            <p className="text-xs text-amber-200/80">
              Varias órdenes alcanzadas el mismo día y aún sin el detalle por minutos: de momento cuenta el peor caso
            </p>
          )}
          <p className="flex flex-wrap items-center gap-2">
            <ConvictionMeter value={bet.conviction} />
            <AssetKindBadge type={bet.assetType} />
          </p>
        </>
      ) : (
        // Sin órdenes no hay cifras que añadir: la fila ya dice el último precio
        orders.length > 0 && (
          <p className="text-xs tabular-nums text-zinc-500">{[reference && `último ${formatPrice(reference)}`, ...orders].filter(Boolean).join(' · ')}</p>
        )
      )}
      <p className="text-sm text-zinc-300">{bet.thesis}</p>
    </div>
  );
}

function Chevron({ open }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

/** Una apuesta en dos líneas: quién es y cuánto pesa (o cómo va), y su recorrido de precio */
function BetRow({ bet, reference, settled, open, onToggle }) {
  const hasPrices = bet.open !== null;
  const waiting = bet.filled === false;
  // Pulsar en cualquier parte de la fila la despliega, salvo en sus propios enlaces y botones
  const toggleFromRow = (event) => {
    if (!event.target.closest('a, button')) onToggle();
  };

  return (
    <li onClick={toggleFromRow} className="cursor-pointer py-2.5 first:pt-0 last:pb-0">
      {/* Las etiquetas pueden partirse en dos líneas; el resultado (o el peso) se queda siempre arriba a la derecha */}
      <div className="flex items-start gap-x-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="font-semibold text-zinc-100">{bet.ticker}</span>
          <TradingViewLink ticker={bet.ticker} />
          {!hasPrices && <AssetKindBadge type={bet.assetType} />}
          <span className={`${CHIP} ${directionClass(bet.direction)}`}>{DIRECTION_LABEL[bet.direction]}</span>
          {hasPrices && <span className="text-xs tabular-nums text-zinc-400">{formatWeight(bet.weight)}</span>}
          {carriedLabel(bet) && (
            <span className={`${CARRIED_CLASS} shrink-0`} title="Ya la tenía al cierre de la semana anterior: esa parte no se vende ni se vuelve a comprar">
              {carriedLabel(bet)}
            </span>
          )}
          {waiting && <span className={`${CHIP} bg-zinc-700/50 text-zinc-300`}>Sin entrar</span>}
          {bet.exitReason && (
            <span className={`${CHIP} ${EXIT_CHIP[bet.exitReason]}`}>
              {EXIT_LABEL[bet.exitReason]}
              {bet.exitDate && ` · ${formatShortWeekday(bet.exitDate)}`}
            </span>
          )}
          {bet.orderPending && <span className={`${CHIP} bg-amber-400/15 text-amber-200`}>Por confirmar</span>}
          {bet.keptPct > 0 && (
            <span className={`${CHIP} bg-zinc-700/50 text-zinc-300`} title="El modelo la repitió la semana siguiente: no se vendió ni pagó comisión">
              {bet.keptPct >= 99.5 ? 'Se mantiene' : 'Se mantiene en parte'}
            </span>
          )}
        </div>

        <span className="flex h-6 shrink-0 items-center gap-2">
          {hasPrices ? (
            <span className={`text-sm font-semibold tabular-nums ${toneClass(bet.netPct)}`}>{formatSignedPercent(bet.netPct ?? 0)}</span>
          ) : (
            <>
              <ConvictionMeter value={bet.conviction} compact />
              <span className="text-sm font-semibold tabular-nums text-zinc-100">{formatWeight(bet.weight)}</span>
            </>
          )}
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`${open ? 'Ocultar' : 'Ver'} la tesis de ${bet.ticker}`}
            className="-m-1 rounded p-1 text-zinc-500 outline-none transition-colors hover:text-zinc-200 focus-visible:text-zinc-200 focus-visible:ring-1 focus-visible:ring-zinc-500"
          >
            <Chevron open={open} />
          </button>
        </span>
      </div>

      {hasPrices ? (
        waiting ? (
          <PriceTrack bet={bet} base={bet.close} price={bet.close} waiting dimmed />
        ) : (
          bet.entry !== null && <PriceTrack bet={{ ...bet, entryLimit: null }} base={bet.entry} price={bet.exit} entered={bet.entry} dimmed={Boolean(bet.exitReason)} />
        )
      ) : reference && hasOrders(bet) ? (
        <PriceTrack bet={bet} base={reference} price={reference} />
      ) : (
        <p className="mt-1.5 text-xs tabular-nums text-zinc-500">
          {hasOrders(bet) ? orderList(bet).join(' · ') : 'Sin órdenes: llega al cierre'}
          {reference && !hasOrders(bet) && ` · último ${formatPrice(reference)}`}
        </p>
      )}

      {open && <BetDetail bet={bet} reference={reference} hasPrices={hasPrices} settled={settled} />}
    </li>
  );
}

/**
 * Las apuestas de una respuesta: el reparto de la cartera y una fila por apuesta. La tesis y las
 * cifras exactas de cada una se despliegan debajo al pulsarla, o todas a la vez con «Ver tesis».
 * @param {{ entry: object, referencePrices?: Record<string, number>, settled?: boolean }} props -
 *   `referencePrices`: último precio de cada activo mientras la semana no ha empezado; `settled`:
 *   la semana ya está liquidada y lo que se enseña es cómo quedó
 */
export default function BetList({ entry, referencePrices, settled = false }) {
  const [opened, setOpened] = useState(() => new Set());
  const allOpen = entry.bets.every((bet) => opened.has(bet.ticker));

  const toggle = (ticker) =>
    setOpened((current) => {
      const next = new Set(current);
      if (next.has(ticker)) next.delete(ticker);
      else next.add(ticker);
      return next;
    });
  // «Ver tesis» las abre todas; cuando ya lo están, las pliega
  const toggleAll = () => setOpened(allOpen ? new Set() : new Set(entry.bets.map((bet) => bet.ticker)));

  return (
    <div>
      <div className="relative">
        <AllocationBar bets={entry.bets} />
        <button type="button" onClick={toggleAll} aria-pressed={allOpen} className="absolute right-0 bottom-0 text-xs text-zinc-400 underline underline-offset-2 hover:text-zinc-200">
          {allOpen ? 'Ocultar tesis' : 'Ver tesis'}
        </button>
      </div>
      <ul className="mt-2.5 divide-y divide-zinc-800/60 border-t border-zinc-800/60 pt-2.5">
        {entry.bets.map((bet) => {
          const reference = referencePrices?.[bet.ticker] > 0 ? referencePrices[bet.ticker] : null;
          return <BetRow key={bet.ticker} bet={bet} reference={reference} settled={settled} open={opened.has(bet.ticker)} onToggle={() => toggle(bet.ticker)} />;
        })}
      </ul>
    </div>
  );
}
