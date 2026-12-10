/**
 * Marca de la app: la esfera del reloj de mercados reducida a lo esencial. La aguja marca la
 * hora y el arco, la sesión que queda por delante. El arco toma `--sky`, el color del cielo a
 * la hora actual (cian donde nadie lo define).
 */
export default function BrandMark({ className = 'h-8 w-8' }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="11.5" className="stroke-zinc-700" strokeWidth="1.5" />
      <path
        d="M21.75 6.04A11.5 11.5 0 0 1 18 27.33"
        className="stroke-(--sky)"
        strokeWidth="2.75"
        strokeLinecap="round"
      />
      <path d="M16 16L21.75 6.04" className="stroke-zinc-100" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="16" cy="16" r="1.6" className="fill-zinc-100" />
      <circle cx="21.75" cy="6.04" r="2.5" className="fill-zinc-50 stroke-zinc-950" strokeWidth="1" />
    </svg>
  );
}
