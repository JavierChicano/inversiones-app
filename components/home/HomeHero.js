'use client';

import { useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useNow } from '@/lib/hooks/useNow';
import { useOfficialHolidays } from '@/lib/hooks/useOfficialHolidays';
import { DIAL_MARKETS, formatCountdown, getMarketState } from '@/lib/utils/marketSessions';
import { buildMarketRow, clock, getLocalZoneLabel, pad, zonedClock } from '@/components/markets/marketText';
import { DEFAULT_SKY, localHour, skyColor } from './dialGeometry';
import EnterLink from './EnterLink';
import MarketBoard from './MarketBoard';
import MarketDial from './MarketDial';

/** Cuánto se puede mover la aguja respecto a la hora real, en minutos: un día atrás, una semana adelante */
const OFFSET_RANGE = [-1440, 7 * 1440];
const clampOffset = (minutes) => Math.min(OFFSET_RANGE[1], Math.max(OFFSET_RANGE[0], minutes));

const shortDateFormat = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

function greetingFor(hour) {
  if (hour >= 6 && hour < 14) return 'Buenos días';
  if (hour >= 14 && hour < 21) return 'Buenas tardes';
  return 'Buenas noches';
}

/**
 * Cabecera de la página de inicio: un reloj de 24 horas en vivo con los mercados que están (y
 * estarán) abiertos en la hora local del visitante. La aguja se puede arrastrar para ver otra hora.
 *
 * Todo lo que depende de la hora se pinta tras montar el componente (ver lib/hooks/useNow.js);
 * el HTML del servidor lleva la esfera vacía y los textos fijos.
 *
 * `children` es el resto de la página: se pinta debajo y hereda `--sky`, el color del cielo a la
 * hora que marca la aguja.
 */
export default function HomeHero({ children }) {
  const { user } = useAuth();
  const now = useNow();
  const officialHolidays = useOfficialHolidays();
  const [offset, setOffset] = useState(0);
  const [hoveredId, setHoveredId] = useState(null);
  const [pinnedId, setPinnedId] = useState(null);

  const ready = now !== null;
  const offsetMinutes = Math.round(offset);
  const isLive = offsetMinutes === 0;
  const viewTime = ready ? now + offsetMinutes * 60_000 : null;
  // Los estados solo cambian de minuto en minuto
  const viewMinute = ready ? Math.floor(viewTime / 60_000) * 60_000 : null;

  const states = useMemo(
    () =>
      viewMinute === null
        ? null
        : DIAL_MARKETS.map((market) => getMarketState(market, viewMinute, officialHolidays)),
    [viewMinute, officialHolidays]
  );
  const zoneLabel = useMemo(() => (ready ? getLocalZoneLabel() : ''), [ready]);

  const activeId = hoveredId ?? pinnedId;
  const activeIndex = DIAL_MARKETS.findIndex((market) => market.id === activeId);

  const rows = DIAL_MARKETS.map((market, index) => buildMarketRow(market, states?.[index], viewMinute));

  const openCount = states ? states.filter((state) => state.isOpen).length : 0;
  const firstName = user?.name?.trim().split(/\s+/)[0];

  let offsetLabel = '';
  if (!isLive) {
    const distance = formatCountdown(Math.abs(offsetMinutes) * 60_000);
    offsetLabel = offsetMinutes > 0 ? `En ${distance}` : `Hace ${distance}`;
  }

  const togglePin = (id) => setPinnedId((current) => (current === id ? null : id));
  const scrub = (update) => setOffset((minutes) => clampOffset(update(minutes)));
  // Al soltar muy cerca de la hora real, la aguja vuelve a ella
  const settle = () => setOffset((minutes) => (Math.abs(minutes) < 4 ? 0 : minutes));

  const activeMarket = activeIndex >= 0 ? DIAL_MARKETS[activeIndex] : null;

  return (
    <div className="sky-tint" style={{ '--sky': ready ? skyColor(localHour(viewTime)) : DEFAULT_SKY }}>
      <section className="relative isolate overflow-hidden">
        <div className="mx-auto grid max-w-400 items-center gap-x-12 gap-y-14 px-6 pb-20 pt-12 sm:px-8 lg:min-h-[calc(100svh-4rem)] lg:grid-cols-2 lg:px-10 lg:py-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)_minmax(0,1fr)]">
          {/* Mensaje */}
          <div className="animate-rise">
            <p
              className={`min-h-4 font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-500 transition-opacity duration-700 ${
                ready ? 'opacity-100' : 'opacity-0'
              }`}
            >
              {ready ? `${greetingFor(new Date(now).getHours())}${firstName ? `, ${firstName}` : ''}` : '\u00A0'}
            </p>

            <h1 className="mt-6 font-display text-[2.5rem] font-normal leading-[1.04] tracking-[-0.02em] text-zinc-50 sm:text-6xl lg:text-[3.25rem] xl:text-[clamp(2.5rem,3.2vw,3.6rem)]">
              <span className="block text-balance">
                Cada mercado tiene <span className="text-(--sky)">su&nbsp;hora.</span>
              </span>
              <span className="block text-balance">Tu cartera, un solo sitio.</span>
            </h1>

            <p className="mt-6 max-w-md text-base leading-relaxed text-zinc-400">
              Acciones, cripto, divisas, staking y posiciones apalancadas en un único registro, con precios
              que se actualizan solos y el análisis justo para saber qué está funcionando.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-4">
              <EnterLink className="group inline-flex items-center gap-3 rounded-full bg-(--sky) py-3 pl-6 pr-5 text-[15px] font-semibold text-zinc-950 transition-[filter,transform] duration-200 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-100 active:scale-[0.98]">
                Entrar al dashboard
                <Arrow className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </EnterLink>
              <a
                href="#dentro"
                className="text-sm text-zinc-400 underline decoration-zinc-700 underline-offset-[6px] transition-colors hover:text-zinc-100 hover:decoration-zinc-400"
              >
                Qué hay dentro
              </a>
            </div>
          </div>

          {/* Reloj */}
          <div className="animate-rise mx-auto w-full max-w-[max(18rem,min(40rem,calc(100svh-13rem)))] [animation-delay:120ms]">
            <div className="relative">
              {/* Resplandor del color de la hora */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-[18%] -z-10 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--sky)_13%,transparent),transparent)]"
              />

              <MarketDial
                states={states}
                viewTime={viewTime}
                realTime={now}
                offsetMinutes={offsetMinutes}
                valueText={ready ? `${shortDateFormat.format(viewTime)}, ${clock(viewTime)}${isLive ? ', ahora' : ''}` : ''}
                activeId={activeId}
                onHover={setHoveredId}
                onPin={togglePin}
                onScrub={scrub}
                onScrubEnd={settle}
                offsetRange={OFFSET_RANGE}
              >
                {/* La hora va clavada en el centro del reloj. Lo dem\u00E1s cuelga de ella \u2014la etiqueta
                    crece hacia arriba y el detalle hacia abajo\u2014 para que ning\u00FAn cambio de texto
                    mueva al resto. */}
                <div className="relative">
                  <p className="absolute inset-x-0 bottom-full mb-[1.1cqw] font-mono text-[clamp(9px,1.9cqw,11px)] uppercase tracking-[0.16em] text-zinc-500">
                    {activeMarket ? activeMarket.name : ready ? shortDateFormat.format(viewTime) : '\u00A0'}
                  </p>
                  <p className="font-mono text-[7.4cqw] font-light leading-none tabular-nums tracking-tight text-zinc-50">
                    {ready ? clock(viewTime) : '--:--'}
                    {/* Los segundos no ocupan ancho: al quitarlos (aguja movida) la hora no se desplaza */}
                    {ready && isLive && (
                      <span className="inline-block w-0 whitespace-nowrap text-left text-[0.42em] text-zinc-500">
                        :{pad(new Date(now).getSeconds())}
                      </span>
                    )}
                  </p>
                  <div className="absolute inset-x-0 top-full">
                    <p className="mt-[0.5em] text-balance text-[clamp(10px,2.3cqw,13px)] leading-snug text-zinc-400">
                      {!ready
                        ? '\u00A0'
                        : activeMarket
                          ? rows[activeIndex].change
                          : `${openCount} de ${DIAL_MARKETS.length} abiertos`}
                    </p>
                    {ready && activeMarket?.city && (
                      <p className="mt-[0.3em] hidden font-mono text-[10px] tabular-nums text-zinc-600 @md:block">
                        {zonedClock(viewTime, activeMarket.timeZone)} en {activeMarket.city}
                      </p>
                    )}
                  </div>
                </div>
              </MarketDial>
            </div>

            {/* Alto fijo y sin saltos de línea: el tablero de debajo no se mueve al arrastrar */}
            <div className="mt-3 flex h-8 items-center justify-between gap-4 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
              <p className="min-w-0 truncate">
                {isLive ? (
                  <>
                    Próximas 24 h
                    {zoneLabel && <span className="hidden sm:inline"> · hora de {zoneLabel}</span>}
                  </>
                ) : (
                  offsetLabel
                )}
              </p>
              {isLive ? (
                <p className="shrink-0 text-right">Arrastra la aguja</p>
              ) : (
                <button
                  type="button"
                  onClick={() => setOffset(0)}
                  className="shrink-0 rounded-full border border-zinc-700 px-3 py-1.5 uppercase tracking-[0.14em] text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-white/5"
                >
                  Volver a ahora
                </button>
              )}
            </div>
          </div>

          {/* Tablero */}
          <div className="animate-rise [animation-delay:240ms] lg:col-span-2 xl:col-span-1">
            <MarketBoard
              rows={rows}
              activeId={activeId}
              pinnedId={pinnedId}
              onHover={setHoveredId}
              onPin={togglePin}
            />
            <p className="mt-4 flex gap-3 px-2 text-[13px] leading-relaxed text-zinc-500">
              <PulseMark className="mt-1 h-3 w-5 shrink-0 text-zinc-500" />
              <span>
                El anillo interior es la app: refresca precios cada 5 minutos y guarda una foto de tu cartera
                cada hora.
              </span>
            </p>
            <p className="mt-2 px-2 pl-10 text-xs leading-relaxed text-zinc-600">
              Con los festivos y las sesiones reducidas de cada plaza.
            </p>
          </div>
        </div>
      </section>

      {children}
    </div>
  );
}

function Arrow({ className }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path d="M3 8h10m0 0L9 4m4 4l-4 4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Miniatura de las marcas del anillo interior del reloj: la de la hora, larga; las de 5 minutos, cortas */
function PulseMark({ className }) {
  return (
    <svg viewBox="0 0 20 12" fill="none" className={className} aria-hidden="true">
      <path d="M2 1v10M18 1v10" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
      <path d="M5.2 6v5M8.4 6v5M11.6 6v5M14.8 6v5" stroke="currentColor" strokeWidth="1" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}
