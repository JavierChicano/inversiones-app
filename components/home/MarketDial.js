'use client';

import { useRef } from 'react';
import { DAY_MS, DIAL_MARKETS } from '@/lib/utils/marketSessions';
import { MARKET_COLORS } from '@/components/markets/marketText';
import { CENTER, SIZE, arcPath, hourToAngle, localHour, polar } from './dialGeometry';

/**
 * Anillo de cada mercado, en el orden de DIAL_MARKETS (de fuera hacia dentro): radio, grosor del arco
 * y ancho de la zona sensible. Las bolsas, con sesión, llevan arcos gruesos; divisas y cripto,
 * que no paran, una línea fina.
 */
const RINGS = [
  { radius: 252, width: 10, hit: 26 },
  { radius: 226, width: 10, hit: 26 },
  { radius: 200, width: 10, hit: 26 },
  { radius: 172, width: 3.5, hit: 18 },
  { radius: 156, width: 3.5, hit: 14 },
];

const HAND_INNER = 144;
const HAND_OUTER = 284;
const PULSE_RADIUS = 131;

const HOUR_TICKS = Array.from({ length: 24 }, (_, hour) => {
  const major = hour % 3 === 0;
  const [x1, y1] = polar(major ? 274 : 279, hourToAngle(hour));
  const [x2, y2] = polar(289, hourToAngle(hour));
  return { hour, major, x1, y1, x2, y2 };
});

const HOUR_LABELS = [0, 3, 6, 9, 12, 15, 18, 21].map((hour) => {
  const [x, y] = polar(308, hourToAngle(hour));
  return { hour, x, y };
});

/**
 * Pulso de la app, al ritmo del cron (cloudflare/cron-worker): una marca cada 5 minutos, cuando se
 * refrescan los precios, y la de cada hora, cuando además se guarda la foto de la cartera, más
 * larga y más clara. 288 marcas en el día, una cada 1,25°.
 */
const PULSE_MINUTES = 5;
const PULSE_PER_HOUR = 60 / PULSE_MINUTES;
const PULSE_TICKS = Array.from({ length: 24 * PULSE_PER_HOUR }, (_, i) => {
  const hourly = i % PULSE_PER_HOUR === 0;
  const angle = (i * 360) / (24 * PULSE_PER_HOUR);
  const [x1, y1] = polar(PULSE_RADIUS - (hourly ? 3 : 1.5), angle);
  const [x2, y2] = polar(PULSE_RADIUS + (hourly ? 4 : 1.5), angle);
  return { i, hourly, x1, y1, x2, y2 };
});

/** Sincroniza la vuelta por minuto del punto del pulso con los segundos reales */
function syncOrbit(element) {
  if (!element || element.dataset.synced) return;
  element.style.animationDelay = `-${Date.now() % 60_000}ms`;
  element.dataset.synced = 'true';
}

/**
 * Reloj de 24 horas con un anillo por mercado. Cada anillo pinta los tramos en los que ese
 * mercado estará abierto durante las 24 horas siguientes a la aguja: con todo su brillo el
 * tramo que ya está en curso y atenuados los que aún no han empezado. Si un mercado no abre en
 * esas 24 horas (fin de semana, festivo), su próxima sesión queda apenas insinuada.
 *
 * @param {object} props
 * @param {Array|null} props.states - estado de cada mercado (getMarketState), en el orden de DIAL_MARKETS
 * @param {number|null} props.viewTime - instante que marca la aguja; `null` hasta que se conoce la hora
 * @param {number|null} props.realTime - instante real, para dejar su marca al mover la aguja
 * @param {number} props.offsetMinutes - minutos que la aguja se ha movido respecto a la hora real
 * @param {string} props.valueText - descripción de la hora marcada, para lectores de pantalla
 * @param {string|null} props.activeId - mercado resaltado
 * @param {(id: string|null) => void} props.onHover
 * @param {(id: string) => void} props.onPin
 * @param {(update: (minutes: number) => number) => void} props.onScrub
 * @param {() => void} props.onScrubEnd
 * @param {[number, number]} props.offsetRange - mínimo y máximo de `offsetMinutes`
 * @param {React.ReactNode} props.children - lectura central
 */
export default function MarketDial({
  states,
  viewTime,
  realTime,
  offsetMinutes,
  valueText,
  activeId,
  onHover,
  onPin,
  onScrub,
  onScrubEnd,
  offsetRange,
  children,
}) {
  const svgRef = useRef(null);
  const dragAngleRef = useRef(null);

  const ready = viewTime !== null && states !== null;
  const handAngle = ready ? hourToAngle(localHour(viewTime)) : 0;
  const isLive = offsetMinutes === 0;

  // Los arcos se colocan respecto a la aguja: lo que empieza dentro de 6 horas queda a 90° de ella
  const arcs = [];
  if (ready) {
    const at = Math.floor(viewTime / 60_000) * 60_000;
    const baseAngle = hourToAngle(localHour(at));

    DIAL_MARKETS.forEach((market, index) => {
      const dimmed = activeId !== null && activeId !== market.id;
      const { next24h, preview } = states[index];

      const addArc = (start, end, opacity, glow) => {
        const sweep = ((end - start) / DAY_MS) * 360;
        if (sweep < 0.3) return;

        arcs.push({
          key: `${market.id}-${start}`,
          d: arcPath(RINGS[index].radius, baseAngle + ((start - at) / DAY_MS) * 360, sweep),
          color: MARKET_COLORS[market.id],
          width: RINGS[index].width,
          opacity: opacity * (dimmed ? 0.3 : 1),
          glow: glow && !dimmed,
        });
      };

      // El mercado resaltado sube un escalón para que se lea aunque aún no haya abierto
      const highlighted = activeId === market.id;

      for (const [start, end] of next24h) {
        const inProgress = start <= at;
        addArc(start, end, inProgress ? 1 : highlighted ? 0.8 : 0.5, inProgress);
      }
      // Sin sesión en las próximas 24 horas: se insinúa dónde caerá la siguiente
      for (const [start, end] of preview) {
        addArc(start, end, highlighted ? 0.5 : 0.22, false);
      }
    });
  }

  const pointerAngle = (event) => {
    const rect = svgRef.current.getBoundingClientRect();
    const x = event.clientX - (rect.left + rect.width / 2);
    const y = event.clientY - (rect.top + rect.height / 2);
    return (Math.atan2(x, -y) * 180) / Math.PI;
  };

  const handlePointerDown = (event) => {
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    dragAngleRef.current = pointerAngle(event);
  };

  const handlePointerMove = (event) => {
    if (dragAngleRef.current === null) return;

    const angle = pointerAngle(event);
    // Diferencia más corta entre los dos ángulos: una vuelta completa suma o resta un día
    const delta = ((angle - dragAngleRef.current + 540) % 360) - 180;
    dragAngleRef.current = angle;
    onScrub((minutes) => minutes + delta * 4);
  };

  const handlePointerEnd = () => {
    if (dragAngleRef.current === null) return;
    dragAngleRef.current = null;
    onScrubEnd();
  };

  const handleKeyDown = (event) => {
    const steps = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15, PageUp: 60, PageDown: -60 };

    if (event.key === 'Home' || event.key === 'Escape') {
      event.preventDefault();
      onScrub(() => 0);
    } else if (steps[event.key]) {
      event.preventDefault();
      onScrub((minutes) => minutes + steps[event.key]);
    }
  };

  return (
    <div className="@container relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="block h-auto w-full select-none overflow-visible"
        role="group"
        aria-label="Reloj de mercados: qué estará abierto en las próximas 24 horas, en tu hora local"
      >
        <defs>
          <filter id="market-dial-glow" x="0" y="0" width={SIZE} height={SIZE} filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation="8" />
          </filter>
        </defs>

        <g aria-hidden="true">
          {/* Escala de 24 horas */}
          {HOUR_TICKS.map((tick) => (
            <line
              key={tick.hour}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              className={tick.major ? 'stroke-zinc-400' : 'stroke-zinc-700'}
              strokeWidth={tick.major ? 1.5 : 1}
              strokeLinecap="round"
            />
          ))}
          {HOUR_LABELS.map((label) => (
            <text
              key={label.hour}
              x={label.x}
              y={label.y}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-zinc-500 font-mono text-[21px] sm:text-[13px]"
            >
              {String(label.hour).padStart(2, '0')}
            </text>
          ))}

          {/* Pista de cada mercado */}
          {DIAL_MARKETS.map((market, index) => (
            <circle
              key={market.id}
              cx={CENTER}
              cy={CENTER}
              r={RINGS[index].radius}
              fill="none"
              strokeWidth="1"
              className={`transition-colors duration-300 ${
                activeId === market.id ? 'stroke-zinc-600' : 'stroke-zinc-800'
              }`}
            />
          ))}

          {/* Pulso de la app */}
          {PULSE_TICKS.map((tick) => (
            <line
              key={tick.i}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              className={tick.hourly ? 'stroke-zinc-500' : 'stroke-zinc-700/80'}
              strokeWidth={tick.hourly ? 1 : 0.75}
              strokeLinecap="round"
            />
          ))}

          {/* Arcos de sesión, cada uno del color de su mercado; los que están en curso, con halo */}
          <g
            fill="none"
            strokeLinecap="round"
            className={`transition-opacity duration-700 ${ready ? 'opacity-100' : 'opacity-0'}`}
          >
            <g filter="url(#market-dial-glow)" opacity="0.45">
              {arcs
                .filter((arc) => arc.glow)
                .map((arc) => (
                  <path key={arc.key} d={arc.d} stroke={arc.color} strokeWidth={arc.width + 2} />
                ))}
            </g>
            {arcs.map((arc) => (
              <path key={arc.key} d={arc.d} stroke={arc.color} strokeOpacity={arc.opacity} strokeWidth={arc.width} />
            ))}
          </g>
        </g>

        {/* Zona sensible de cada anillo */}
        {DIAL_MARKETS.map((market, index) => (
          <circle
            key={market.id}
            cx={CENTER}
            cy={CENTER}
            r={RINGS[index].radius}
            fill="none"
            stroke="transparent"
            strokeWidth={RINGS[index].hit}
            pointerEvents="stroke"
            className="cursor-pointer"
            aria-hidden="true"
            onPointerEnter={() => onHover(market.id)}
            onPointerLeave={() => onHover(null)}
            onClick={() => onPin(market.id)}
          />
        ))}

        {ready && (
          <>
            {/* Al mover la aguja, la hora real deja su marca */}
            {!isLive && realTime !== null && (
              <line
                x1={CENTER}
                y1={CENTER - HAND_INNER}
                x2={CENTER}
                y2={CENTER - HAND_OUTER}
                transform={`rotate(${hourToAngle(localHour(realTime))} ${CENTER} ${CENTER})`}
                className="stroke-zinc-500"
                strokeWidth="1"
                strokeDasharray="2 5"
                strokeLinecap="round"
                aria-hidden="true"
              />
            )}

            <g transform={`rotate(${round3(handAngle)} ${CENTER} ${CENTER})`}>
              <g aria-hidden="true" pointerEvents="none">
                <line
                  x1={CENTER}
                  y1={CENTER - HAND_INNER}
                  x2={CENTER}
                  y2={CENTER - HAND_OUTER}
                  className="stroke-zinc-50"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                {DIAL_MARKETS.map((market, index) =>
                  states[index].isOpen ? (
                    <circle
                      key={market.id}
                      cx={CENTER}
                      cy={CENTER - RINGS[index].radius}
                      r={RINGS[index].width > 5 ? 4 : 3}
                      className="fill-zinc-50 stroke-zinc-950"
                      strokeWidth="2"
                    />
                  ) : null
                )}
              </g>

              {/* Tirador: se arrastra (o se mueve con las flechas) para ver otra hora */}
              <g
                role="slider"
                tabIndex={0}
                aria-label="Hora que marca el reloj"
                aria-valuemin={offsetRange[0]}
                aria-valuemax={offsetRange[1]}
                aria-valuenow={offsetMinutes}
                aria-valuetext={valueText}
                className="group/knob cursor-grab outline-none active:cursor-grabbing"
                style={{ touchAction: 'none' }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onLostPointerCapture={handlePointerEnd}
                onKeyDown={handleKeyDown}
              >
                <circle cx={CENTER} cy={CENTER - HAND_OUTER} r="26" fill="transparent" />
                <circle
                  cx={CENTER}
                  cy={CENTER - HAND_OUTER}
                  r="13"
                  fill="none"
                  strokeWidth="1.5"
                  className="stroke-zinc-50/0 transition-colors duration-200 group-hover/knob:stroke-zinc-50/40 group-focus-visible/knob:stroke-zinc-50"
                />
                <circle
                  cx={CENTER}
                  cy={CENTER - HAND_OUTER}
                  r="6.5"
                  className="fill-zinc-50 stroke-zinc-950"
                  strokeWidth="2"
                />
              </g>
            </g>
          </>
        )}
      </svg>

      {/* Punto que recorre el pulso una vez por minuto. Fuera del SVG para que el giro lo haga el
          compositor: animado dentro, obligaría a repintar el dial entero en cada fotograma. */}
      <div ref={syncOrbit} aria-hidden="true" className="dial-orbit pointer-events-none absolute inset-0">
        <span
          className="absolute left-1/2 size-[0.8%] min-h-0.75 min-w-0.75 -translate-x-1/2 -translate-y-1/2 rounded-full bg-(--sky)"
          style={{ top: `${((CENTER - PULSE_RADIUS) / SIZE) * 100}%` }}
        />
      </div>

      {/* Lectura central */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 w-[31%] -translate-x-1/2 -translate-y-1/2 text-center">
        {children}
      </div>
    </div>
  );
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}
