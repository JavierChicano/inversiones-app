/** Fila «concepto · aclaración … valor» de los resúmenes en un solo bloque (Divisas y Apalancar). */
export default function SummaryRow({ label, hint, tone = 'text-white', total = false, children }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-2.5 ${total ? 'border-t border-zinc-700' : ''}`}>
      <dt className={`text-sm ${total ? 'font-semibold text-white' : 'text-zinc-400'}`}>
        {label}
        {hint && <span className="text-zinc-500"> · {hint}</span>}
      </dt>
      <dd className={`whitespace-nowrap font-semibold tabular-nums ${tone}`}>{children}</dd>
    </div>
  );
}
