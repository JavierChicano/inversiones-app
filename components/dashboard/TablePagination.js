'use client';

const BUTTON =
  'px-3 py-2 text-sm rounded-lg border border-zinc-700 bg-zinc-800 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed hover:bg-zinc-700';

/**
 * Pie de página común de las tablas del panel. No pinta nada si todo cabe en una página.
 * @param {{ page: number, totalPages: number, start: number, pageSize: number, total: number,
 *   noun: string, onChange: (page: number) => void }} props - `start`: filas anteriores a la página
 */
export default function TablePagination({ page, totalPages, start, pageSize, total, noun, onChange }) {
  if (totalPages <= 1) return null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-4 pt-4 border-t border-zinc-800">
      <div className="text-sm text-zinc-400">
        Mostrando <span className="text-white font-semibold">{start + 1}</span> a{' '}
        <span className="text-white font-semibold">{Math.min(start + pageSize, total)}</span> de{' '}
        <span className="text-white font-semibold">{total}</span> {noun}
      </div>

      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onChange(page - 1)} disabled={page === 1} className={BUTTON}>
          Anterior
        </button>
        <div className="flex items-center gap-1 text-sm text-zinc-400">
          {page} / {totalPages}
        </div>
        <button type="button" onClick={() => onChange(page + 1)} disabled={page === totalPages} className={BUTTON}>
          Siguiente
        </button>
      </div>
    </div>
  );
}
