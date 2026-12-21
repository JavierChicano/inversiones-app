/**
 * Eco del reloj de mercados de la cabecera: sus anillos, vacíos, y un único arco del color de la
 * hora (`--sky`). Decoración del cierre de la página de inicio y del acceso.
 */
export default function DialRings({ className }) {
  return (
    <svg viewBox="0 0 680 680" fill="none" className={className} aria-hidden="true">
      {[252, 226, 200, 174, 148].map((radius) => (
        <circle key={radius} cx="340" cy="340" r={radius} className="stroke-zinc-800/80" strokeWidth="0.75" />
      ))}
      <path
        d="M121.76 214A252 252 0 0 0 121.76 466"
        className="stroke-(--sky)"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  );
}
