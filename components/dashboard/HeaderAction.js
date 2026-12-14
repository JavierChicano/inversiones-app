'use client';

import { createPortal } from 'react-dom';
import { useHeaderActionSlot } from '@/app/dashboard/layout';
import { PlusIcon } from '../icons';

/**
 * Acción principal de una página del panel ("+ Transacción", "+ Cambio"...). Se pinta dentro de
 * la cabecera, junto a "Ocultar" y "Actualizar", en lugar de flotar sobre el contenido: el
 * antiguo botón redondo de la esquina tapaba la última columna de las tablas y, en móvil, parte
 * de los gráficos.
 *
 * Por debajo de `lg` es solo el icono, en un hueco de ancho fijo que la cabecera reserva
 * siempre: así el título no cambia de ancho entre páginas con acción y sin ella.
 */
export default function HeaderAction({ label, title, onClick }) {
  const slot = useHeaderActionSlot();
  if (!slot) return null;

  return createPortal(
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className="btn-primary flex items-center gap-2 rounded-lg px-2.5 lg:px-4"
    >
      <PlusIcon className="h-5 w-5" />
      <span className="hidden lg:inline">{label}</span>
    </button>,
    slot
  );
}
