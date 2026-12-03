'use client';

import { useAuth } from '@/context/AuthContext';
import { useCache } from '@/context/CacheContext';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import DashboardNav from '@/components/dashboard/DashboardNav';

const RefreshContext = createContext(null);

/**
 * `handleRefresh` vacía la caché y aumenta `refreshVersion`; las páginas lo incluyen en las
 * dependencias de su efecto de carga para volver a pedir datos sin recargar la página.
 */
export function useRefresh() {
  const context = useContext(RefreshContext);
  if (!context) {
    throw new Error('useRefresh debe ser usado dentro de DashboardLayout');
  }
  return context;
}

export default function DashboardLayout({ children }) {
  const { isHydrated, token, logout } = useAuth();
  const { invalidateAllDashboardData } = useCache();
  const [refreshVersion, setRefreshVersion] = useState(0);

  // El proxy solo comprueba la cookie. Si se llega aquí sin token en el navegador (sesión
  // cerrada en otra pestaña, almacenamiento borrado, página restaurada con "Atrás" tras cerrar
  // sesión...) las páginas no pueden pedir datos: se cierra la sesión del todo y se vuelve al inicio.
  const hasNoSession = isHydrated && !token;

  useEffect(() => {
    if (hasNoSession) logout();
  }, [hasNoSession, logout]);

  const handleRefresh = useCallback(() => {
    invalidateAllDashboardData();
    setRefreshVersion((version) => version + 1);
  }, [invalidateAllDashboardData]);

  const value = useMemo(() => ({ handleRefresh, refreshVersion }), [handleRefresh, refreshVersion]);

  // Mientras se redirige no se pinta nada del área privada.
  if (hasNoSession) {
    return <div className="min-h-screen bg-background" />;
  }

  return (
    <RefreshContext.Provider value={value}>
      <div className="min-h-screen bg-background">
        <main className="max-w-480 mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <DashboardNav />
          {children}
        </main>
      </div>
    </RefreshContext.Provider>
  );
}
