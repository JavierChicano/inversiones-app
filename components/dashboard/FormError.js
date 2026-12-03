/** Mensaje de error de un formulario o modal (p. ej. el `{ error }` que devuelve la API). */
export default function FormError({ message, className = '' }) {
  if (!message) return null;

  return (
    <p
      role="alert"
      className={`rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200 ${className}`.trim()}
    >
      {message}
    </p>
  );
}
