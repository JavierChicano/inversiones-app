import { ExternalLinkIcon } from '@/components/icons';
import { tradingViewUrl } from '@/lib/utils/tradingView';

/**
 * Tramos de convicción, del más frío al más cálido. El color solo refuerza: cuántos segmentos se
 * llenan, la palabra y la cifra dicen lo mismo. Sin verde ni rojo, que en la página significan
 * ganancia y pérdida.
 */
const CONVICTION_BANDS = [
  { upTo: 3, label: 'Baja', color: '#94a3b8' },
  { upTo: 6, label: 'Media', color: '#38bdf8' },
  { upTo: 8, label: 'Alta', color: '#fbbf24' },
  { upTo: 10, label: 'Muy alta', color: '#f97316' },
];
const CONVICTION_STEPS = Array.from({ length: 10 }, (_, index) => index + 1);

/** Tramo al que pertenece una convicción de 1 a 10 */
export function convictionBand(value) {
  return CONVICTION_BANDS.find((band) => value <= band.upTo) ?? CONVICTION_BANDS[CONVICTION_BANDS.length - 1];
}

/**
 * Convicción de una apuesta como un medidor de diez segmentos, con su tramo y su cifra. En
 * `compact` el medidor es más pequeño y solo lleva la cifra: cabe en la línea del activo.
 * @param {{ value: number, compact?: boolean, className?: string }} props - de 1 a 10
 */
export function ConvictionMeter({ value, compact = false, className = '' }) {
  const band = convictionBand(value);

  return (
    <span
      className={`inline-flex shrink-0 items-center ${compact ? 'gap-1.5' : 'gap-2'} ${className}`.trim()}
      title={`Convicción ${value} de 10 (${band.label.toLowerCase()})`}
    >
      <span aria-hidden="true" className={`flex ${compact ? 'gap-px' : 'gap-0.5'}`}>
        {CONVICTION_STEPS.map((step) => (
          <span
            key={step}
            className={`bg-zinc-800 ${compact ? 'h-2.5 w-1 rounded-[1.5px]' : 'h-3 w-1.5 rounded-[2px]'}`}
            style={step <= value ? { backgroundColor: band.color } : undefined}
          />
        ))}
      </span>
      {compact ? (
        <span className="text-xs tabular-nums text-zinc-400">
          <span className="sr-only">Convicción </span>
          {value}
        </span>
      ) : (
        <span className="text-xs text-zinc-300">
          <span className="sr-only">Convicción </span>
          {band.label} <span className="tabular-nums text-zinc-500">· {value}/10</span>
        </span>
      )}
    </span>
  );
}

const KINDS = {
  ETF: { label: 'ETF', title: 'Fondo cotizado (ETF)', className: 'border-indigo-400/40 bg-indigo-400/10 text-indigo-200' },
  STOCK: { label: 'Acción', title: 'Acción de una empresa', className: 'border-zinc-700/80 text-zinc-400' },
};

/**
 * Acción o ETF. Se distinguen por el texto y, además, por el color: el ETF va teñido y la acción,
 * neutra. Sin tipo conocido todavía no pinta nada.
 * @param {{ type?: string|null }} props
 */
export function AssetKindBadge({ type }) {
  const kind = KINDS[type];
  if (!kind) return null;

  return (
    <span title={kind.title} className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none ${kind.className}`}>
      {kind.label}
    </span>
  );
}

/** Icono junto al ticker que abre la ficha del activo en TradingView en otra pestaña (como en el panel) */
export function TradingViewLink({ ticker }) {
  const href = tradingViewUrl(ticker, 'STOCK');
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="Ver en TradingView"
      aria-label={`Ver ${ticker} en TradingView (se abre en otra pestaña)`}
      className="-m-1 inline-flex shrink-0 rounded p-1 text-zinc-500 outline-none transition-colors hover:text-sky-300 focus-visible:text-sky-300 focus-visible:ring-1 focus-visible:ring-zinc-500"
    >
      <ExternalLinkIcon className="h-3.5 w-3.5" />
    </a>
  );
}
