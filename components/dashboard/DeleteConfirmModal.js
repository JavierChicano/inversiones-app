'use client';

import { useState } from 'react';
import { useBackdropClose } from '@/lib/hooks/useBackdropClose';
import FormError from './FormError';

/**
 * Confirmación de borrado, común a todas las tablas. Si `onDelete` falla, enseña el error y sigue
 * abierta para reintentarlo; si va bien, se cierra.
 *
 * @param {{ children: import('react').ReactNode, onClose: () => void, onDelete: () => Promise<void> }} props
 *   `children`: la pregunta, p. ej. «¿Borrar la compra de AAPL?»
 */
export default function DeleteConfirmModal({ children, onClose, onDelete }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // Mientras se borra no se puede cerrar: el resultado se perdería
  const close = () => {
    if (!loading) onClose();
  };
  const backdropProps = useBackdropClose(close);

  const handleDelete = async () => {
    setLoading(true);
    setError(null);
    try {
      await onDelete();
      onClose();
    } catch (deleteError) {
      console.error(deleteError);
      // fetch lanza TypeError cuando no hay conexión
      setError(
        deleteError instanceof TypeError ? 'No se pudo conectar con el servidor. Inténtalo de nuevo.' : deleteError.message
      );
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 m-0 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" {...backdropProps}>
      <div role="dialog" aria-modal="true" aria-label="Confirmar borrado" className="w-full max-w-md rounded-xl border border-zinc-800 bg-zinc-900 p-6">
        <h3 className="mb-4 text-xl font-bold text-white">Confirmar borrado</h3>
        <p className="mb-2 text-zinc-300">{children}</p>
        <p className="mb-6 text-sm text-zinc-500">Esta acción no se puede deshacer.</p>

        <FormError message={error} className="mb-6" />

        <div className="flex gap-3">
          <button type="button" onClick={close} disabled={loading} className="btn-secondary flex-1">
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={loading}
            className="flex-1 rounded-lg bg-red-600 px-4 py-2 text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? 'Borrando...' : 'Borrar'}
          </button>
        </div>
      </div>
    </div>
  );
}
