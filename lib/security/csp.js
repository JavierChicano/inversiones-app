/**
 * Content-Security-Policy de las páginas de la app.
 *
 * El token de sesión vive en localStorage, así que cualquier script ajeno que llegara a
 * ejecutarse en la página (un XSS, una dependencia comprometida que inyecte código) podría
 * leerlo. Esta política es la segunda barrera: el navegador solo ejecuta los scripts que llevan
 * el `nonce` de esta petición —un valor aleatorio nuevo en cada carga, que pone Next.js en sus
 * propios scripts— y los que esos scripts cargan a su vez (`strict-dynamic`). Un `<script>`
 * inyectado no conoce el nonce y no se ejecuta. Además, la página solo puede enviar datos a su
 * propio origen (`connect-src`, `img-src`, `form-action`).
 *
 * Los estilos sí admiten `unsafe-inline`: React escribe atributos `style` y esos no pueden
 * llevar nonce. Un estilo inyectado no puede leer el token.
 *
 * Los informes HTML subidos por el usuario tienen su propia política, más estricta
 * (ver app/api/reports/[id]/view/route.js).
 */

/** Valor aleatorio de un solo uso para los scripts de una respuesta. */
export function createNonce() {
  return Buffer.from(crypto.randomUUID()).toString('base64');
}

/**
 * @param {string} nonce
 * @param {{ isDev?: boolean }} [options] - En desarrollo React necesita `eval` (trazas de error)
 *   y el servidor recarga en caliente por WebSocket.
 * @returns {string}
 */
export function buildContentSecurityPolicy(nonce, { isDev = process.env.NODE_ENV === 'development' } = {}) {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];

  if (!isDev) directives.push('upgrade-insecure-requests');

  return directives.join('; ');
}
