'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CashIcon, EditIcon, TrashIcon } from '@/components/icons';

const MENU_WIDTH = 192;
const ITEM_HEIGHT = 36;
const GAP = 8;

/** Acciones de fila: el mismo nombre, icono y color en todas las tablas */
export const ROW_ACTIONS = {
  sell: { label: 'Vender', Icon: CashIcon },
  edit: { label: 'Editar', Icon: EditIcon },
  delete: { label: 'Borrar', Icon: TrashIcon, danger: true },
};

/**
 * Menú «⋮» de una fila. La lista se pinta en <body> con posición fija: dentro de la tabla, que tiene
 * desplazamiento horizontal, quedaría recortada en las últimas filas.
 *
 * @param {{ label: string, actions: Partial<Record<keyof typeof ROW_ACTIONS, () => void>> }} props
 *   `label`: nombre accesible del botón; `actions`: qué hace cada acción, en el orden en que salen
 */
export default function RowMenu({ label, actions }) {
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const [position, setPosition] = useState(null);
  const isOpen = position !== null;
  const names = Object.keys(actions);

  useEffect(() => {
    if (!isOpen) return undefined;

    menuRef.current?.querySelector('button')?.focus({ preventScroll: true });

    const close = () => setPosition(null);
    const handlePointer = (event) => {
      if (!menuRef.current?.contains(event.target) && !buttonRef.current?.contains(event.target)) close();
    };
    const handleKey = (event) => {
      if (event.key !== 'Escape') return;
      close();
      buttonRef.current?.focus();
    };

    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    // Con posición fija no acompaña a la fila: se cierra al desplazar o cambiar de tamaño
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);

    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [isOpen]);

  const toggle = () => {
    if (isOpen) {
      setPosition(null);
      return;
    }
    const rect = buttonRef.current.getBoundingClientRect();
    const height = names.length * ITEM_HEIGHT + 2;
    const fitsBelow = rect.bottom + GAP + height <= window.innerHeight;
    setPosition({
      top: fitsBelow ? rect.bottom + GAP : Math.max(GAP, rect.top - GAP - height),
      left: Math.max(GAP, rect.right - MENU_WIDTH),
    });
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-expanded={isOpen}
        className="p-1 text-zinc-400 transition-colors hover:text-white"
      >
        <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
        </svg>
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: position.top, left: position.left, width: MENU_WIDTH }}
            className="fixed z-50 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-800 shadow-lg"
          >
            {names.map((name) => {
              const { label: text, Icon, danger } = ROW_ACTIONS[name];
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => {
                    setPosition(null);
                    actions[name]();
                  }}
                  className={`flex h-9 w-full items-center gap-2 px-4 text-left text-sm transition-colors hover:bg-zinc-700 ${danger ? 'text-red-400' : 'text-white'}`}
                >
                  <Icon className="h-4 w-4" />
                  {text}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
