import { useCallback, useEffect, useRef } from 'react';
import { createReturnRefresher } from '@/lib/refreshOnReturn';

/** ¿Responde el servidor? Un 401 también cuenta: de la sesión caducada avisa la propia página. */
async function serverResponds() {
  const token = localStorage.getItem('auth_token');
  if (!token) return false;

  const response = await fetch('/api/system/status', { headers: { Authorization: `Bearer ${token}` } });
  return response.ok || response.status === 401;
}

/**
 * Llama a `refresh` al volver a la pestaña (o a la ventana, o al recuperar la conexión) si los datos
 * tienen más de 5 minutos.
 * @param {() => void} refresh - función estable (useCallback)
 * @returns {() => void} para avisar de que los datos se acaban de recargar por otra vía
 */
export function useRefreshOnReturn(refresh) {
  const refresher = useRef(null);

  useEffect(() => {
    const instance = createReturnRefresher({
      isVisible: () => document.visibilityState === 'visible',
      probe: serverResponds,
      refresh,
    });
    refresher.current = instance;

    // `focus` cubre la ventana que seguía a la vista en otra pantalla mientras se usaba otro programa
    document.addEventListener('visibilitychange', instance.onReturn);
    window.addEventListener('focus', instance.onReturn);
    window.addEventListener('online', instance.onReturn);

    return () => {
      instance.stop();
      document.removeEventListener('visibilitychange', instance.onReturn);
      window.removeEventListener('focus', instance.onReturn);
      window.removeEventListener('online', instance.onReturn);
    };
  }, [refresh]);

  return useCallback(() => refresher.current?.markFresh(), []);
}
