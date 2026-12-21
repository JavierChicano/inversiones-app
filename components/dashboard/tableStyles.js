/**
 * Una sola regla para todas las tablas del panel (propuesta 1.3):
 *  - una cabecera: minúscula inicial, gris y pequeña, alineada igual que su columna;
 *  - texto a la izquierda y números a la derecha, con cifras de ancho fijo (`tabular-nums`) para
 *    que se puedan comparar de un vistazo;
 *  - en móvil, una tarjeta por fila (lista `md:hidden`) en vez de una tabla que hay que deslizar.
 *
 * Son clases de Tailwind: el relleno vertical de las celdas lo pone cada tabla según su densidad.
 */

/** Fila de cabecera */
export const HEAD_ROW = 'border-b border-zinc-800';

/** Celda de cabecera, sin alineación */
export const HEAD_CELL = 'px-4 py-3 text-xs font-medium text-zinc-500 whitespace-nowrap';

/** Cabecera de una columna de texto */
export const TH_TEXT = `${HEAD_CELL} text-left`;

/** Cabecera de una columna numérica o de acciones */
export const TH_NUM = `${HEAD_CELL} text-right`;

/** Fila del cuerpo */
export const BODY_ROW = 'border-b border-zinc-800/50 transition-colors hover:bg-zinc-800/30';

/** Celda de texto (añadir el relleno vertical) */
export const TD_TEXT = 'px-4 text-left';

/** Celda numérica: a la derecha, cifras de ancho fijo y sin partir */
export const TD_NUM = 'px-4 text-right tabular-nums whitespace-nowrap';

/** Lista de tarjetas que sustituye a la tabla en móvil */
export const CARD_LIST = 'divide-y divide-zinc-800/60 md:hidden';

/** Una tarjeta de la lista móvil */
export const CARD_ITEM = 'py-3 first:pt-0 last:pb-0';
