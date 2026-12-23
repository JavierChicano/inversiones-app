/**
 * Página de la tabla de cambios de divisa, agrupada por año (del más reciente al más antiguo).
 *
 * Solo cuentan para paginar los cambios de los años desplegados. La cabecera de un año que sigue
 * en la página siguiente se repite allí; la de un año plegado sale una vez, donde le toca.
 *
 * @param {Array<{ date: string|number|Date }>} exchanges
 * @param {{ isOpen: (year: number, index: number) => boolean, page: number, pageSize: number }} options
 *   `index` es la posición del año en la lista (0, el más reciente)
 * @returns {{ groups: Array<{ year: number, open: boolean, exchanges: Array, rows: Array }>,
 *   page: number, totalPages: number, totalRows: number, start: number }}
 *   `exchanges` son todos los del año y `rows` los que caen en la página
 */
export function paginateExchangeYears(exchanges, { isOpen, page, pageSize }) {
  const sorted = [...exchanges].sort((a, b) => new Date(b.date) - new Date(a.date));
  const years = [];
  for (const exchange of sorted) {
    const year = new Date(exchange.date).getFullYear();
    if (years.at(-1)?.year !== year) years.push({ year, exchanges: [] });
    years.at(-1).exchanges.push(exchange);
  }

  let totalRows = 0;
  const placed = years.map((group, index) => {
    const open = isOpen(group.year, index);
    const first = totalRows;
    if (open) totalRows += group.exchanges.length;
    return { ...group, open, first };
  });

  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  const end = start + pageSize;

  const groups = placed
    .map(({ first, ...group }) => ({
      ...group,
      rows: group.open ? group.exchanges.slice(Math.max(0, start - first), Math.max(0, end - first)) : [],
      // Un año plegado justo al final de la última página se queda en ella
      closedHere: !group.open && first >= start && (first < end || safePage === totalPages),
    }))
    .filter((group) => group.rows.length > 0 || group.closedHere)
    .map(({ closedHere, ...group }) => group);

  return { groups, page: safePage, totalPages, totalRows, start };
}
