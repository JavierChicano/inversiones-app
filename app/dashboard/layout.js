'use client';

import { useAuth } from '@/context/AuthContext';
import { useCache } from '@/context/CacheContext';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import DashboardNav from '@/components/dashboard/DashboardNav';
import { DEFAULT_SKY, localHour, skyColor } from '@/components/home/dialGeometry';
import { useNowMinute } from '@/lib/hooks/useNow';
import { useRefreshOnReturn } from '@/lib/hooks/useRefreshOnReturn';

const RefreshContext = createContext(null);

/**
 * `handleRefresh` vacía la caché y aumenta `refreshVersion`; las páginas lo incluyen en las
 * dependencias de su efecto de carga para volver a pedir datos sin recargar la página. Al recargar
 * dejan en pantalla lo que había hasta que llega lo nuevo, sin volver al estado de carga. También
 * ocurre solo al volver a la pestaña con datos viejos (useRefreshOnReturn).
 */
export function useRefresh() {
  const context = useContext(RefreshContext);
  if (!context) {
    throw new Error('useRefresh debe ser usado dentro de DashboardLayout');
  }
  return context;
}

const HeaderActionSlotContext = createContext(null);

/**
 * Hueco de la cabecera del panel donde cada página pinta su acción principal (añadir
 * transacción, añadir cambio de divisa...). Es el elemento del DOM, o null hasta que la
 * cabecera se ha montado; lo usa `HeaderAction` para colocar ahí su botón con un portal.
 */
export function useHeaderActionSlot() {
  return useContext(HeaderActionSlotContext);
}

export default function DashboardLayout({ children }) {
  const { isHydrated, token, logout } = useAuth();
  const { invalidateAllDashboardData } = useCache();
  const now = useNowMinute();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [headerActionSlot, setHeaderActionSlot] = useState(null);

  // El proxy solo comprueba la cookie. Si se llega aquí sin token en el navegador (sesión
  // cerrada en otra pestaña, almacenamiento borrado, página restaurada con "Atrás" tras cerrar
  // sesión...) las páginas no pueden pedir datos: se cierra la sesión del todo y se vuelve al inicio.
  const hasNoSession = isHydrated && !token;

  useEffect(() => {
    if (hasNoSession) logout();
  }, [hasNoSession, logout]);

  const reload = useCallback(() => {
    invalidateAllDashboardData();
    setRefreshVersion((version) => version + 1);
  }, [invalidateAllDashboardData]);

  const markFresh = useRefreshOnReturn(reload);

  const handleRefresh = useCallback(() => {
    markFresh();
    reload();
  }, [markFresh, reload]);

  const value = useMemo(() => ({ handleRefresh, refreshVersion }), [handleRefresh, refreshVersion]);

  // Mientras se redirige no se pinta nada del área privada.
  if (hasNoSession) {
    return <div className="min-h-screen bg-background" />;
  }

  return (
    <RefreshContext.Provider value={value}>
      <HeaderActionSlotContext.Provider value={headerActionSlot}>
        {/* El panel toma el color del cielo a la hora real (`--sky`), como la barra de navegación:
            lo usan los botones, la pestaña activa y los modales que se abren dentro. */}
        <div
          className="sky-tint min-h-screen bg-background"
          style={{ '--sky': now === null ? DEFAULT_SKY : skyColor(localHour(now)) }}
        >
          {/* Por debajo de `lg` deja sitio a la barra de secciones fija abajo (DashboardNav) */}
          <main className="max-w-480 mx-auto px-4 pt-6 pb-24 sm:px-6 lg:px-8 lg:pb-8">
            <DashboardNav actionSlotRef={setHeaderActionSlot} />
            {children}
          </main>
        </div>
      </HeaderActionSlotContext.Provider>
    </RefreshContext.Provider>
  );
}
