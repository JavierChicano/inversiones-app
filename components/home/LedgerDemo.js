'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_OPERATIONS, DEMO_OPERATION_IDS, computeDemo, toggleDemoOperation } from '@/lib/utils/demoLedger';
import EnterLink from './EnterLink';

/**
 * Color de cada activo de la cartera de ejemplo. Va con el activo, no con su puesto: al vender
 * AAPL y quedar por detrás de BTC, ninguno cambia de color. Es un par ya validado en la paleta
 * de mercados (components/markets/marketText.js).
 */
const ASSETS = [
  { ticker: 'AAPL', color: '#0ea5e9' },
  { ticker: 'BTC', color: '#ca8a04' },
];

// Formato español para toda la demostración: "2.620,00 $", "+14,8 %". El símbolo corto del dólar
// es el mismo que usan los textos del cuaderno.
const moneyFormat = (currency) =>
  new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    useGrouping: 'always',
  });
const usdFormat = moneyFormat('USD');
const eurFormat = moneyFormat('EUR');
const decimalFormat = (digits) =>
  new Intl.NumberFormat('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const oneDecimal = decimalFormat(1);
const twoDecimals = decimalFormat(2);
const quantityFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });

const sign = (value) => (value > 0 ? '+' : '');
const usd = (value) => usdFormat.format(value);
const signedUsd = (value) => `${sign(value)}${usdFormat.format(value)}`;
const signedEur = (value) => `${sign(value)}${eurFormat.format(value)}`;
const percent = (value) => `${Math.round(value)} %`;
const signedPercent = (value) => `${sign(value)}${oneDecimal.format(value)} %`;
const rate = (value) => twoDecimals.format(value);
const amount = (value) => quantityFormat.format(value);
const gainClass = (value) => (value >= 0 ? 'text-profit' : 'text-loss');

/**
 * Con qué se pinta —sin verse— una sección que aún no tiene operaciones: así ocupa desde el
 * principio el mismo sitio que cuando se enciende, y marcar o desmarcar no mueve lo de debajo.
 */
const EMPTY = {
  portfolio: { value: 0, invested: 0, roi: 0, holdings: [] },
  analysis: { realized: 0, winRate: 0, trades: 0 },
  fx: { difference: 0, rateThen: 0, rateNow: 0 },
  staking: { ticker: 'ETH', annualCoin: 0, annualUsd: 0 },
  leverage: { exposure: 0, netPnl: 0, roi: 0 },
};

/**
 * Demostración interactiva de la página de inicio: a la izquierda, un cuaderno con operaciones
 * de ejemplo que se marcan y desmarcan; a la derecha, lo que la app devuelve con ellas, calculado
 * al momento con sus mismos motores (lib/utils/demoLedger.js).
 *
 * Al entrar en pantalla las operaciones se apuntan solas, una a una, para que se vea cómo cada
 * apunte va encendiendo su parte. Nada se guarda: es una demostración.
 */
export default function LedgerDemo() {
  const [selected, setSelected] = useState([]);
  const [hoveredTicker, setHoveredTicker] = useState(null);
  const ledgerRef = useRef(null);
  // Cancela lo que quede por apuntarse solo (lo fija el efecto de abajo)
  const cancelPlaybackRef = useRef(null);

  const demo = useMemo(() => computeDemo(selected), [selected]);

  // La primera vez que el cuaderno entra en pantalla, las operaciones se apuntan solas
  useEffect(() => {
    const node = ledgerRef.current;
    if (!node) return undefined;

    const timers = [];
    const cancel = () => timers.splice(0).forEach(clearTimeout);
    cancelPlaybackRef.current = cancel;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const play = () => {
      DEMO_OPERATION_IDS.forEach((id, index) => {
        timers.push(
          setTimeout(
            () => setSelected((current) => (current.includes(id) ? current : toggleDemoOperation(current, id))),
            reduceMotion ? 0 : 400 + index * 520
          )
        );
      });
    };

    if (!('IntersectionObserver' in window)) {
      play();
      return cancel;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          play();
        }
      },
      { threshold: 0.35 }
    );
    observer.observe(node);

    return () => {
      observer.disconnect();
      cancel();
    };
  }, []);

  // En cuanto el visitante toca el cuaderno, manda él
  const toggle = (id) => {
    cancelPlaybackRef.current?.();
    setSelected((current) => toggleDemoOperation(current, id));
  };
  const setAll = (ids) => {
    cancelPlaybackRef.current?.();
    setSelected(ids);
  };

  const portfolio = demo.portfolio ?? EMPTY.portfolio;
  const analysis = demo.analysis ?? EMPTY.analysis;
  const fx = demo.fx ?? EMPTY.fx;
  const staking = demo.staking ?? EMPTY.staking;
  const leverage = demo.leverage ?? EMPTY.leverage;

  const holdings = ASSETS.map((asset) => ({
    ...asset,
    ...(portfolio.holdings.find((holding) => holding.ticker === asset.ticker) ?? { value: 0, quantity: 0 }),
  })).map((holding) => ({ ...holding, isHeld: holding.value > 0 }));
  const heldCount = holdings.filter((holding) => holding.isHeld).length;

  return (
    <div className="grid gap-x-16 gap-y-16 lg:grid-cols-12">
      {/* Lo que apuntas */}
      <div className="lg:col-span-5">
        <ColumnHeader title="Lo que apuntas" note="Operaciones de ejemplo. Márcalas y desmárcalas." />

        <ul ref={ledgerRef} className="border-b border-zinc-800/80">
          {DEMO_OPERATIONS.map((operation) => {
            const isOn = selected.includes(operation.id);

            return (
              <li key={operation.id} className="border-t border-zinc-800/80">
                <button
                  type="button"
                  role="switch"
                  aria-checked={isOn}
                  onClick={() => toggle(operation.id)}
                  className="group grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 px-1 py-4 text-left outline-none transition-colors hover:bg-white/3 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-zinc-500"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-5 w-5 items-center justify-center rounded-full border transition-colors duration-300 ${
                      isOn
                        ? 'border-transparent bg-(--sky) text-zinc-950'
                        : 'border-zinc-600 text-transparent group-hover:border-zinc-400'
                    }`}
                  >
                    <svg viewBox="0 0 12 12" fill="none" className="h-3 w-3">
                      <path d="M2.5 6.5l2.5 2.5 4.5-5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>

                  <span className="min-w-0">
                    <span
                      className={`block text-[17px] leading-snug transition-colors duration-300 ${
                        isOn ? 'text-zinc-100' : 'text-zinc-500'
                      }`}
                    >
                      {operation.title}
                    </span>
                    <span className="mt-0.5 block text-sm text-zinc-500">{operation.detail}</span>
                  </span>

                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                    {operation.scope}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 px-1 text-sm">
          <button
            type="button"
            onClick={() => setAll(DEMO_OPERATION_IDS)}
            disabled={selected.length === DEMO_OPERATION_IDS.length}
            className="text-zinc-300 underline decoration-zinc-700 underline-offset-[6px] transition-colors hover:text-zinc-50 hover:decoration-zinc-400 disabled:text-zinc-600 disabled:no-underline"
          >
            Apuntarlo todo
          </button>
          <button
            type="button"
            onClick={() => setAll([])}
            disabled={selected.length === 0}
            className="text-zinc-300 underline decoration-zinc-700 underline-offset-[6px] transition-colors hover:text-zinc-50 hover:decoration-zinc-400 disabled:text-zinc-600 disabled:no-underline"
          >
            Empezar de cero
          </button>
        </div>
      </div>

      {/* Lo que te devuelve */}
      <div className="lg:col-span-7">
        <ColumnHeader
          title="Lo que te devuelve"
          note="Calculado con el motor de la app, a precios de ejemplo."
        />

        <div className="border-b border-zinc-800/80">
          <Output
            name="Vista general"
            href="/dashboard"
            isActive={demo.portfolio !== null}
            hint="Apunta una compra y aparece tu cartera."
          >
            <div
              role="img"
              aria-label={`Reparto de la cartera: ${holdings
                .filter((holding) => holding.isHeld)
                .map((holding) => `${holding.ticker} ${Math.round(holding.percentage)} %`)
                .join(', ')}`}
              className="flex h-3 w-full"
            >
              {holdings.map((holding, index) => (
                <span
                  key={holding.ticker}
                  title={holding.isHeld ? `${holding.ticker}: ${usd(holding.value)}` : undefined}
                  onPointerEnter={() => setHoveredTicker(holding.ticker)}
                  onPointerLeave={() => setHoveredTicker(null)}
                  className={`h-full min-w-0 rounded-sm transition-[flex-grow,opacity,margin] duration-700 ease-out ${
                    hoveredTicker && hoveredTicker !== holding.ticker ? 'opacity-40' : ''
                  }`}
                  style={{
                    flexGrow: holding.value,
                    flexBasis: 0,
                    backgroundColor: holding.color,
                    // Separación de 2 px entre tramos, solo si hay dos a la vista
                    marginRight: holding.isHeld && heldCount > 1 && index === 0 ? 2 : 0,
                  }}
                />
              ))}
            </div>

            {/* Los dos activos están siempre en la leyenda, tengan posición o no: la lista no
                cambia de alto ni de orden al comprar o vender */}
            <ul className="mt-3 grid gap-x-10 gap-y-1.5 sm:grid-cols-2">
              {holdings.map((holding) => (
                <li
                  key={holding.ticker}
                  onPointerEnter={holding.isHeld ? () => setHoveredTicker(holding.ticker) : undefined}
                  onPointerLeave={holding.isHeld ? () => setHoveredTicker(null) : undefined}
                  className={`flex h-5 items-baseline gap-2 whitespace-nowrap text-sm transition-opacity duration-300 ${
                    !holding.isHeld || (hoveredTicker && hoveredTicker !== holding.ticker) ? 'opacity-40' : ''
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 self-center rounded-xs"
                    style={{ backgroundColor: holding.color }}
                  />
                  <span className="font-medium text-zinc-100">{holding.ticker}</span>
                  {holding.isHeld ? (
                    <>
                      <span className="text-zinc-500">{amount(holding.quantity)} uds.</span>
                      <span className="ml-auto font-mono tabular-nums text-zinc-300">
                        <AnimatedNumber value={holding.percentage} format={percent} />
                      </span>
                      <span className={`w-16 text-right font-mono tabular-nums ${gainClass(holding.gainLossPercent)}`}>
                        <AnimatedNumber value={holding.gainLossPercent} format={signedPercent} />
                      </span>
                    </>
                  ) : (
                    <span className="text-zinc-500">sin posición</span>
                  )}
                </li>
              ))}
            </ul>

            <dl className="mt-5 grid grid-cols-3 items-end gap-x-6">
              <Stat label="Valor" value={portfolio.value} format={usd} />
              <Stat label="Invertido" value={portfolio.invested} format={usd} />
              <Stat label="ROI" value={portfolio.roi} format={signedPercent} isGain />
            </dl>
          </Output>

          <Output
            name="Análisis"
            href="/dashboard/analytics"
            isActive={demo.analysis !== null}
            hint="Apunta una venta y verás lo que ya has materializado."
          >
            <dl className="grid grid-cols-3 items-end gap-x-6">
              <Stat label="P&L realizado" value={analysis.realized} format={signedUsd} isGain />
              <Stat label="Win rate" value={analysis.winRate} format={percent} />
              <Stat label="Ventas" value={analysis.trades} format={(value) => String(Math.round(value))} />
            </dl>
          </Output>

          <Output
            name="Divisas"
            href="/dashboard/divisas"
            isActive={demo.fx !== null}
            hint="Apunta un cambio y se compara con el tipo de hoy."
          >
            <dl className="grid grid-cols-3 items-end gap-x-6">
              <Stat label="Frente a hoy" value={fx.difference} format={signedEur} isGain />
              <Stat label="Cambiaste a" value={fx.rateThen} format={rate} />
              <Stat label="Hoy está a" value={fx.rateNow} format={rate} />
            </dl>
          </Output>

          <Output
            name="Staking Hub"
            href="/dashboard/staking"
            isActive={demo.staking !== null}
            hint="Apunta una posición en staking y se proyecta su recompensa."
          >
            <dl className="grid grid-cols-3 items-end gap-x-6">
              <Stat
                label="Recompensa al año"
                value={staking.annualCoin}
                format={(value) => `${rate(value)} ${staking.ticker}`}
              />
              <Stat label="A precio de hoy" value={staking.annualUsd} format={usd} />
            </dl>
          </Output>

          <Output
            name="Apalancar"
            href="/dashboard/apalancar"
            isActive={demo.leverage !== null}
            hint="Apunta un CFD y verás su exposición y su riesgo."
          >
            {/* La regla de precios solo existe con el CFD apuntado, pero su hueco está siempre */}
            <div className="h-16">
              {demo.leverage && (
                <LiquidationTrack
                  liquidation={demo.leverage.liquidationPrice}
                  entry={demo.leverage.entryPrice}
                  current={demo.leverage.currentPrice}
                />
              )}
            </div>
            <dl className="mt-4 grid grid-cols-3 items-end gap-x-6">
              <Stat label="Exposición" value={leverage.exposure} format={usd} />
              <Stat label="P&L latente" value={leverage.netPnl} format={signedUsd} isGain />
              <Stat label="ROI sobre garantía" value={leverage.roi} format={signedPercent} isGain />
            </dl>
          </Output>
        </div>

        <p className="mt-5 text-sm leading-relaxed text-zinc-500">
          Y además,{' '}
          <EnterLink
            href="/dashboard/watchlist"
            className="text-zinc-300 underline decoration-zinc-700 underline-offset-4 transition-colors hover:decoration-zinc-400"
          >
            Watchlist
          </EnterLink>{' '}
          con precios objetivo y{' '}
          <EnterLink
            href="/dashboard/profile"
            className="text-zinc-300 underline decoration-zinc-700 underline-offset-4 transition-colors hover:decoration-zinc-400"
          >
            Perfil
          </EnterLink>{' '}
          con tus informes y tu disciplina de aportación.
        </p>
      </div>
    </div>
  );
}

function ColumnHeader({ title, note }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 pb-5">
      <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-300">{title}</h3>
      <p className="text-sm text-zinc-500">{note}</p>
    </div>
  );
}

/**
 * Una sección del dashboard y lo que enseñaría: apagada, con una pista, hasta que hay con qué.
 * La pista y el contenido comparten celda, así que la sección mide lo mismo de las dos formas.
 */
function Output({ name, href, isActive, hint, children }) {
  return (
    <div className="grid gap-x-8 gap-y-3 border-t border-zinc-800/80 py-6 sm:grid-cols-[10.5rem_minmax(0,1fr)]">
      <div>
        <EnterLink
          href={href}
          className={`group inline-flex items-baseline gap-2 font-display text-2xl leading-tight tracking-[-0.01em] outline-none transition-colors duration-500 focus-visible:underline ${
            isActive ? 'text-zinc-50' : 'text-zinc-600'
          }`}
        >
          {name}
          <svg
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            className="h-3.5 w-3.5 translate-y-px text-zinc-600 transition-[color,transform] duration-300 group-hover:translate-x-1 group-hover:text-(--sky)"
          >
            <path d="M3 8h10m0 0L9 4m4 4l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </EnterLink>
      </div>

      <div className="grid min-w-0">
        <p
          className={`col-start-1 row-start-1 text-sm leading-relaxed text-zinc-600 sm:pt-1.5 ${
            isActive ? 'invisible' : ''
          }`}
        >
          {hint}
        </p>
        <div className={`col-start-1 row-start-1 min-w-0 ${isActive ? 'animate-rise' : 'invisible'}`}>
          {children}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, format, isGain = false }) {
  return (
    <div>
      <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">{label}</dt>
      <dd
        className={`mt-1.5 whitespace-nowrap font-mono text-[clamp(1rem,1.5vw,1.25rem)] tabular-nums leading-tight ${
          isGain ? gainClass(value) : 'text-zinc-50'
        }`}
      >
        <AnimatedNumber value={value} format={format} />
      </dd>
    </div>
  );
}

/**
 * Número que recorre el camino hasta su nuevo valor en lugar de saltar. Arranca desde cero al
 * aparecer; con movimiento reducido cambia de golpe.
 */
function AnimatedNumber({ value, format }) {
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);

  useEffect(() => {
    const from = shownRef.current;
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500;
    const startedAt = performance.now();
    let frame;

    const step = (time) => {
      const progress = duration === 0 ? 1 : Math.min(1, (time - startedAt) / duration);
      const next = from + (value - from) * (1 - (1 - progress) ** 3);
      shownRef.current = next;
      setShown(next);
      if (progress < 1) frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return format(shown);
}

/**
 * Dónde está el precio respecto a la entrada y a la liquidación de una posición larga: una regla
 * de precios con las tres marcas y, resaltado, el tramo que va ganado (o perdido).
 */
function LiquidationTrack({ liquidation, entry, current }) {
  const padding = (Math.max(entry, current) - liquidation) * 0.14;
  const min = liquidation - padding;
  const max = Math.max(entry, current) + padding;
  const position = (price) => `${((price - min) / (max - min)) * 100}%`;
  const price = (value) => `${amount(value)} $`;

  return (
    <div
      role="img"
      aria-label={`Precio de liquidación ${price(liquidation)}, entrada ${price(entry)}, precio actual ${price(current)}`}
      className="relative h-16 font-mono text-[11px] tabular-nums text-zinc-400"
    >
      {/* Entrada: etiqueta arriba para no chocar con las otras dos */}
      <span className="absolute top-0 -translate-x-1/2 whitespace-nowrap" style={{ left: position(entry) }}>
        Entrada {price(entry)}
      </span>

      <span className="absolute inset-x-0 top-8 h-px bg-zinc-700" />
      <span
        className={`absolute top-[31px] h-[3px] rounded-full ${current >= entry ? 'bg-profit' : 'bg-loss'}`}
        style={{
          left: position(Math.min(entry, current)),
          width: `calc(${position(Math.max(entry, current))} - ${position(Math.min(entry, current))})`,
        }}
      />
      <span className="absolute top-[26px] h-3 w-px bg-loss" style={{ left: position(liquidation) }} />
      <span className="absolute top-[26px] h-3 w-px bg-zinc-300" style={{ left: position(entry) }} />
      <span
        className="absolute top-[27px] h-[11px] w-[11px] -translate-x-1/2 rounded-full border-2 border-zinc-950 bg-zinc-50"
        style={{ left: position(current) }}
      />

      <span className="absolute bottom-0 whitespace-nowrap" style={{ left: 0 }}>
        Liquidación {price(liquidation)}
      </span>
      <span className="absolute bottom-0 right-0 whitespace-nowrap text-zinc-200">Ahora {price(current)}</span>
    </div>
  );
}
