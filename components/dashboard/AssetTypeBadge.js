const LABELS = {
  STOCK: 'Acción',
  CRYPTO: 'Cripto',
  FIAT: 'Divisa',
  INDEX: 'Índice',
};

/**
 * Nombre en español del tipo de activo ('STOCK' → 'Acción'). Sin tipo conocido, 'Acción'.
 * @param {string} [type]
 * @returns {string}
 */
export function assetTypeLabel(type) {
  return LABELS[type] || LABELS.STOCK;
}

/**
 * Etiqueta del tipo de activo: la misma en todas las tablas y para todos los tipos (propuesta 1.3).
 * Neutra a propósito: el tipo no es bueno ni malo, así que no lleva color.
 * @param {{ type?: string, className?: string }} props
 */
export default function AssetTypeBadge({ type, className = '' }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md border border-zinc-700/80 px-1.5 py-0.5 text-[11px] font-medium leading-none text-zinc-400 ${className}`}
    >
      {assetTypeLabel(type)}
    </span>
  );
}
