// Cabeceras de seguridad de todas las respuestas (páginas, API y ficheros estáticos). La
// Content-Security-Policy de las páginas no está aquí: lleva un nonce distinto en cada petición
// y la pone proxy.js (ver lib/security/csp.js).
const securityHeaders = [
  // El navegador no adivina el tipo de un fichero: un JSON o un texto nunca se ejecuta como script
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Nadie puede incrustar la app en un iframe para engañar con clics (clickjacking)
  { key: 'X-Frame-Options', value: 'DENY' },
  // A otros sitios solo se les dice de qué dominio viene la visita, nunca la ruta
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Una pestaña abierta desde la app (o que la abre) no obtiene una referencia a su ventana
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  // La app no usa cámara, micrófono, ubicación, pagos ni USB: se desactivan también para
  // cualquier script que llegara a ejecutarse en ella
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Sin la cabecera `X-Powered-By: Next.js`: no hace falta anunciar con qué está hecha la app
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
