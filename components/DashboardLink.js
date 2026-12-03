'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * Enlace hacia el área privada (/dashboard/*).
 *
 * Desde fuera del dashboard navega con una carga completa del documento en lugar de con el
 * router cliente. El router guarda unos 5 minutos lo que respondió cada ruta, incluida la
 * redirección a "/" que devuelve el proxy cuando la cookie de sesión falta o ha caducado; una
 * navegación SPA posterior reutilizaría esa redirección aunque la sesión ya sea válida. Con la
 * carga completa decide siempre el proxy con la cookie actual.
 *
 * Dentro del dashboard la cookie ya ha sido validada y se usa <Link> (navegación instantánea).
 */
export default function DashboardLink({ href = '/dashboard', children, ...props }) {
  const pathname = usePathname();

  if (pathname?.startsWith('/dashboard')) {
    return (
      <Link href={href} {...props}>
        {children}
      </Link>
    );
  }

  return (
    <a href={href} {...props}>
      {children}
    </a>
  );
}
