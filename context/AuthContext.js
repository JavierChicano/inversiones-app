'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  clearSession,
  getServerSessionSnapshot,
  getSessionSnapshot,
  notifySessionChange,
  saveSession,
  subscribeToSession,
} from '@/lib/auth/sessionStore';

const AuthContext = createContext(null);

const DASHBOARD_PATH = '/dashboard';
const LOGOUT_TIMEOUT_MS = 5000;

// Cierres de sesión en curso (a nivel de módulo: son únicos por pestaña).
let pendingSessionEnd = null;
let pendingSignOut = null;

/**
 * Borra la cookie de sesión en el servidor y después la sesión local. Nunca lanza:
 * si no hay red, la sesión local se limpia igualmente y la cookie caducará por sí sola
 * (o se borrará la próxima vez que se detecte la inconsistencia).
 */
function endSession() {
  pendingSessionEnd ??= (async () => {
    try {
      // Se envía el token para que el servidor lo revoque: deja de servir aunque exista una copia.
      const { token } = getSessionSnapshot();

      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        keepalive: true,
        signal: AbortSignal.timeout(LOGOUT_TIMEOUT_MS),
      });
    } catch {
      // Se continúa con la limpieza local.
    }

    clearSession();
  })().finally(() => {
    pendingSessionEnd = null;
  });

  return pendingSessionEnd;
}

/**
 * Cierra la sesión y vuelve al inicio con una carga completa del documento, que descarta
 * todo lo que hay en memoria: datos cacheados del usuario y caché del router.
 */
function signOutAndGoHome() {
  pendingSignOut ??= endSession().then(() => {
    window.location.replace('/');
  });

  return pendingSignOut;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return context;
}

export function AuthProvider({ children }) {
  const { isHydrated, token, user } = useSyncExternalStore(
    subscribeToSession,
    getSessionSnapshot,
    getServerSessionSnapshot
  );
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  // Revalida el token persistido contra el servidor. Una respuesta correcta además deja la
  // cookie de sesión alineada con este token (la fija /api/auth/verify), de modo que el proxy
  // y el cliente coinciden sobre si hay sesión.
  useEffect(() => {
    if (!token) return;

    const controller = new AbortController();

    const verifySession = async () => {
      let response;

      try {
        response = await fetch('/api/auth/verify', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: controller.signal,
        });
      } catch {
        // Sin red o petición cancelada: no es motivo para cerrar la sesión.
        return;
      }

      // Solo un rechazo explícito invalida la sesión (token inválido/expirado o usuario borrado).
      // Un 5xx puntual del servidor o de la base de datos no debe desloguear al usuario.
      if (response.status === 401 || response.status === 404) {
        if (window.location.pathname.startsWith(DASHBOARD_PATH)) {
          signOutAndGoHome();
        } else {
          endSession();
        }
        return;
      }

      if (!response.ok) return;

      // Solo se refresca el usuario si esta sigue siendo la sesión guardada: si mientras tanto
      // se ha cerrado o cambiado, una respuesta tardía no debe resucitarla.
      const data = await response.json().catch(() => null);
      if (data?.user && !controller.signal.aborted && getSessionSnapshot().token === token) {
        saveSession(token, data.user);
      }
    };

    verifySession();

    return () => controller.abort();
  }, [token]);

  // Al restaurar la página desde la caché de avance/retroceso del navegador (p. ej. "Atrás"
  // después de cerrar sesión) el estado en memoria es antiguo: se relee la sesión.
  useEffect(() => {
    const onPageShow = (event) => {
      if (!event.persisted) return;
      pendingSignOut = null;
      notifySessionChange();
    };

    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  /**
   * Inicia sesión o registra al usuario y guarda la sesión. Lanza un Error con un mensaje
   * apto para mostrar si algo falla.
   * @param {'login'|'register'} mode
   * @param {{ email: string, password: string, name?: string }} credentials
   */
  const authenticate = useCallback(async (mode, credentials) => {
    const isRegister = mode === 'register';

    // Si hay un cierre de sesión en curso se espera a que termine: su respuesta borraría
    // la cookie recién creada y su limpieza local, la sesión nueva.
    if (pendingSessionEnd) await pendingSessionEnd;

    let response;
    try {
      response = await fetch(isRegister ? '/api/auth/register' : '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
      });
    } catch {
      throw new Error('No se pudo conectar con el servidor. Verifica tu conexión a internet.');
    }

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(data?.error || `Error al ${isRegister ? 'registrarse' : 'iniciar sesión'}`);
    }

    if (!data?.token || !data?.user) {
      throw new Error('Error del servidor. Por favor, intenta de nuevo.');
    }

    if (!saveSession(data.token, data.user)) {
      // La cookie ya está creada pero el token no se puede guardar: se deshace para no
      // dejar una sesión a medias.
      endSession();
      throw new Error('Tu navegador bloquea el almacenamiento local y no se puede guardar la sesión.');
    }

    return data.user;
  }, []);

  const logout = useCallback(() => signOutAndGoHome(), []);

  /**
   * Sustituye el token de la sesión actual (el servidor emite uno nuevo al cambiar la contraseña,
   * porque los anteriores quedan invalidados).
   */
  const replaceToken = useCallback((newToken) => {
    const current = getSessionSnapshot();
    if (!newToken || !current.token) return false;
    return saveSession(newToken, current.user);
  }, []);

  /**
   * Sustituye los datos del usuario de la sesión actual (p. ej. tras guardar sus preferencias).
   * Devuelve `false` si no hay sesión o no se puede escribir en el almacenamiento.
   */
  const updateUser = useCallback((nextUser) => {
    const current = getSessionSnapshot();
    if (!nextUser || !current.token) return false;
    return saveSession(current.token, nextUser);
  }, []);

  const openAuthModal = useCallback(() => setIsAuthModalOpen(true), []);
  const closeAuthModal = useCallback(() => setIsAuthModalOpen(false), []);

  const value = useMemo(
    () => ({
      user,
      token,
      // `false` en el servidor y durante la hidratación: hasta entonces no se sabe si hay sesión.
      isHydrated,
      isAuthenticated: !!user && !!token,
      authenticate,
      logout,
      replaceToken,
      updateUser,
      isAuthModalOpen,
      openAuthModal,
      closeAuthModal,
    }),
    [
      user,
      token,
      isHydrated,
      authenticate,
      logout,
      replaceToken,
      updateUser,
      isAuthModalOpen,
      openAuthModal,
      closeAuthModal,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
