'use client';

import { useAuth } from '@/context/AuthContext';
import DashboardLink from '@/components/DashboardLink';

/**
 * Entrada al área privada desde la página de inicio: con sesión enlaza a `href`; sin sesión
 * abre el modal de acceso (que al terminar lleva al dashboard).
 */
export default function EnterLink({ href = '/dashboard', className, children }) {
  const { isAuthenticated, openAuthModal } = useAuth();

  if (isAuthenticated) {
    return (
      <DashboardLink href={href} className={className}>
        {children}
      </DashboardLink>
    );
  }

  return (
    <button type="button" onClick={openAuthModal} className={className}>
      {children}
    </button>
  );
}
