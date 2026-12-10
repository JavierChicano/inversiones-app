'use client';

/**
 * Tablero de mercados junto al reloj: nombre, estado y cuánto falta para que abra o cierre.
 * Es también la versión en texto del dial; pasar por una fila (o fijarla con un clic) resalta
 * su anillo.
 *
 * Tres disposiciones: lista (móvil y columna lateral en pantallas anchas), dos columnas (tablet)
 * y una franja de cinco celdas bajo el reloj (lg), donde cada celda apila sus cuatro datos.
 *
 * Las filas no cambian de alto: al mover la aguja cambian los textos, pero cada uno ocupa siempre
 * una línea (se corta con puntos suspensivos si no cabe). En festivos y sesiones reducidas el
 * motivo ocupa el sitio del horario en lugar de añadir una línea.
 *
 * @param {object} props
 * @param {Array<object>} props.rows - filas de buildMarketRow (components/markets/marketText.js);
 *   `isOpen: null` mientras no se conoce la hora
 * @param {string|null} props.activeId
 * @param {string|null} props.pinnedId
 * @param {(id: string|null) => void} props.onHover
 * @param {(id: string) => void} props.onPin
 */
export default function MarketBoard({ rows, activeId, pinnedId, onHover, onPin }) {
  return (
    <ul className="grid grid-cols-1 border-b border-zinc-800/80 sm:grid-cols-2 lg:grid-cols-5 xl:grid-cols-1">
      {rows.map((row) => {
        const isActive = activeId === row.id;
        const isFaded = activeId !== null && !isActive;

        return (
          <li key={row.id} className="border-t border-zinc-800/80">
            <button
              type="button"
              aria-pressed={pinnedId === row.id}
              onPointerEnter={() => onHover(row.id)}
              onPointerLeave={() => onHover(null)}
              onFocus={() => onHover(row.id)}
              onBlur={() => onHover(null)}
              onClick={() => onPin(row.id)}
              className={`flex h-full w-full gap-x-3 px-2 py-4 text-left outline-none transition-[background-color,opacity] duration-300 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-zinc-500 ${
                isActive ? 'bg-white/4' : ''
              } ${isFaded ? 'opacity-45' : ''}`}
            >
              <span
                aria-hidden="true"
                className="w-0.75 shrink-0 rounded-full"
                style={{ backgroundColor: row.color }}
              />

              <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] content-start items-baseline gap-x-3 gap-y-1.5 lg:grid-cols-1 xl:grid-cols-[minmax(0,1fr)_auto]">
                <span className="truncate text-[15px] font-medium text-zinc-100">
                  {row.name}
                  <span className="ml-2 font-mono text-[11px] font-normal tracking-wide text-zinc-500 lg:hidden xl:inline">
                    {row.venues}
                  </span>
                </span>

                {/* Alineado a la derecha, como el horario de debajo: los estados quedan en columna */}
                <span
                  className={`flex items-center gap-1.5 justify-self-end font-mono text-[11px] uppercase tracking-[0.14em] lg:justify-self-start xl:justify-self-end ${
                    row.isOpen ? 'text-zinc-100' : 'text-zinc-500'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${row.isOpen ? '' : 'ring-1 ring-inset ring-zinc-600'}`}
                    style={row.isOpen ? { backgroundColor: row.color } : undefined}
                  />
                  {row.status || '\u00A0'}
                </span>

                {/* Segunda l\u00EDnea, de alto fijo: cu\u00E1nto falta y, a su lado, el horario. Manda el
                    primero; si no caben los dos, se recorta el segundo. */}
                <span className="col-span-full flex h-5 min-w-0 items-baseline justify-between gap-x-3 lg:h-auto lg:flex-col lg:items-start lg:gap-y-1.5 xl:h-5 xl:flex-row xl:items-baseline xl:gap-y-0">
                  <span className="min-h-5 max-w-full shrink-0 truncate text-sm leading-5 text-zinc-400">
                    {row.change}
                  </span>
                  {/* Festivo o sesi\u00F3n reducida: el motivo ocupa el sitio del horario */}
                  <span
                    title={row.special ? row.note : undefined}
                    className={`min-h-4 min-w-0 max-w-full truncate leading-4 ${
                      row.special ? 'text-xs text-zinc-300' : 'font-mono text-[11px] tabular-nums text-zinc-500'
                    }`}
                  >
                    {row.special || row.hours}
                  </span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
