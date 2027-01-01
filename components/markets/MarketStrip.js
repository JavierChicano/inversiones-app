'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import DashboardLink from '@/components/DashboardLink';
import { useOfficialHolidays } from '@/lib/hooks/useOfficialHolidays';
import { getMarketState, selectMarkets } from '@/lib/utils/marketSessions';
import { buildMarketRow, getLocalZoneLabel } from './marketText';

/**
 * Mercados en la barra de navegación: de un vistazo, cuáles están abiertos y hasta (o desde)
 * qué hora, en la hora local del navegador. Al pulsar se despliega el detalle de cada uno.
 *
 * En la barra solo se ven los que caben: la fila tiene una línea de alto y los que no entran
 * bajan a una segunda que queda oculta. El contador del final y el panel los incluyen todos.
 *
 * @param {object} props
 * @param {string[]|null} props.marketIds - mercados elegidos por el usuario; `null` = todos
 * @param {number|null} props.now - minuto actual (ms); `null` mientras no se conoce la hora
 * @param {boolean} props.canCustomize - hay sesión: se enlaza al ajuste del perfil
 */
export default function MarketStrip({ marketIds, now, canCustomize }) {
  const officialHolidays = useOfficialHolidays();
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef(null);
  const panelId = useId();

  const markets = useMemo(() => selectMarkets(marketIds), [marketIds]);
  const rows = useMemo(
    () =>
      markets.map((market) =>
        buildMarketRow(market, now === null ? null : getMarketState(market, now, officialHolidays), now)
      ),
    [markets, now, officialHolidays]
  );

  // Cerrar al pulsar fuera o con Escape
  useEffect(() => {
    if (!isOpen) return undefined;

    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setIsOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  if (rows.length === 0) return <div className="flex-1" />;

  const ready = now !== null;
  const openCount = rows.filter((row) => row.isOpen).length;

  return (
    // De md en adelante no crece: la marca y el acceso se reparten el hueco a partes iguales (Navbar)
    // y el bloque queda en el centro de la pantalla. En móvil sigue pegado a la derecha.
    <div ref={rootRef} className="relative flex min-w-0 flex-1 justify-end md:flex-initial md:justify-center">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        aria-label={ready ? `Mercados: ${openCount} de ${rows.length} abiertos. Ver detalle` : 'Mercados'}
        onClick={() => setIsOpen((open) => !open)}
        className={`flex min-w-0 max-w-full items-center gap-3 rounded-xl px-1.5 py-1.5 text-left sm:px-2.5 outline-none transition-[background-color,opacity] duration-500 hover:bg-white/4 focus-visible:ring-1 focus-visible:ring-zinc-500 ${
          isOpen ? 'bg-white/4' : ''
        } ${ready ? 'opacity-100' : 'opacity-0'}`}
      >
        <span aria-hidden="true" className="hidden h-9 min-w-0 flex-wrap overflow-hidden md:flex">
          {rows.map((row) => (
            <span
              key={row.id}
              title={row.note || undefined}
              className="flex h-9 flex-col justify-center border-l border-zinc-800 px-3 first:border-l-0 first:pl-0.5"
            >
              <span
                className={`flex items-center gap-1.5 whitespace-nowrap font-mono text-[10px] uppercase leading-none tracking-[0.14em] ${
                  row.isOpen ? 'text-zinc-200' : 'text-zinc-500'
                }`}
              >
                <StatusDot isOpen={row.isOpen} color={row.color} />
                {row.name}
              </span>
              <span
                className={`mt-1.5 whitespace-nowrap pl-3 text-xs leading-none tabular-nums ${
                  row.isOpen ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {row.status === 'Festivo' ? `festivo · ${row.next}` : row.next || '\u00A0'}
              </span>
            </span>
          ))}
        </span>

        <span
          aria-hidden="true"
          className="flex shrink-0 items-center gap-2 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.12em] text-zinc-400"
        >
          {/* Sin sitio para la fila (móvil): un punto y, si cabe, la palabra */}
          <span className="flex items-center gap-1.5 md:hidden">
            <StatusDot isOpen={openCount > 0} />
            <span className="hidden sm:inline">Mercados</span>
          </span>
          <span className="tabular-nums text-zinc-200">
            {openCount}/{rows.length}
          </span>
          <svg
            viewBox="0 0 12 12"
            fill="none"
            className={`hidden h-3 w-3 transition-transform duration-200 min-[360px]:block ${isOpen ? 'rotate-180' : ''}`}
          >
            <path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>

      {isOpen && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Estado de los mercados"
          className="fixed inset-x-3 top-18 z-50 max-h-[calc(100svh-5.5rem)] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 shadow-[0_24px_60px_rgba(0,0,0,0.6)] md:absolute md:inset-x-auto md:left-1/2 md:top-full md:mt-3 md:w-108 md:-translate-x-1/2"
        >
          <div className="flex items-baseline justify-between gap-4 px-5 pb-3 pt-4">
            <p className="font-display text-xl leading-none text-zinc-50">Mercados</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
              {openCount} de {rows.length} abiertos · hora de {getLocalZoneLabel() || 'tu zona'}
            </p>
          </div>

          <ul>
            {rows.map((row) => (
              <li
                key={row.id}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5 border-t border-zinc-800/80 px-5 py-3.5"
              >
                <span
                  aria-hidden="true"
                  className={`w-0.75 self-stretch rounded-full ${row.note ? 'row-span-3' : 'row-span-2'}`}
                  style={{ backgroundColor: row.color }}
                />
                <span className="min-w-0 truncate text-[15px] font-medium text-zinc-100">
                  {row.name}
                  <span className="ml-2 font-mono text-[11px] font-normal tracking-wide text-zinc-500">
                    {row.venues}
                  </span>
                </span>
                {/* Alineado a la derecha, como el horario de debajo: los estados quedan en columna */}
                <span
                  className={`flex items-center gap-1.5 justify-self-end font-mono text-[11px] uppercase tracking-[0.14em] ${
                    row.isOpen ? 'text-zinc-100' : 'text-zinc-500'
                  }`}
                >
                  <StatusDot isOpen={row.isOpen} color={row.color} />
                  {row.status}
                </span>
                <span className="col-start-2 text-sm text-zinc-400">{row.change}</span>
                <span className="col-start-3 text-right font-mono text-[11px] tabular-nums text-zinc-500">
                  {row.hours}
                </span>
                {row.note && <span className="col-span-2 col-start-2 text-xs text-zinc-400">{row.note}</span>}
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between gap-4 border-t border-zinc-800/80 px-5 py-3.5 text-xs text-zinc-500">
            <p>Con festivos y sesiones reducidas.</p>
            {canCustomize ? (
              <DashboardLink
                href="/dashboard/profile#mercados"
                onClick={() => setIsOpen(false)}
                className="shrink-0 text-zinc-200 underline decoration-zinc-600 underline-offset-4 transition-colors hover:decoration-zinc-300"
              >
                Elegir mercados
              </DashboardLink>
            ) : (
              <p className="text-right">Con tu cuenta eliges cuáles ver.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Punto relleno (abierto) o hueco (cerrado). Con `color` va en el del mercado; sin él, como en el
 * resumen, en el acento de la página.
 */
function StatusDot({ isOpen, color }) {
  return (
    <span
      aria-hidden="true"
      className={`h-1.5 w-1.5 shrink-0 rounded-full ${isOpen ? 'bg-(--sky)' : 'ring-1 ring-inset ring-zinc-600'}`}
      style={isOpen && color ? { backgroundColor: color } : undefined}
    />
  );
}
