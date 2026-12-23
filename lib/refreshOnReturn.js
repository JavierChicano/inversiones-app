/**
 * Recarga de los datos del panel al volver a la pestaña.
 *
 * Mientras la pestaña está en segundo plano no hace nada: ni temporizadores ni peticiones. Al
 * volver mira la edad de los datos que hay en pantalla y, si son viejos, los pide otra vez.
 */

/** Edad a partir de la cual se recargan: lo que tarda el cron en refrescar los precios */
export const STALE_AFTER_MS = 5 * 60 * 1000;

/** Reintentos si al volver no hay conexión (un portátil que despierta tarda unos segundos en tenerla) */
export const RETRY_DELAYS_MS = [2_000, 5_000, 15_000];

/**
 * @param {{
 *   isVisible: () => boolean,
 *   probe: () => Promise<boolean>,
 *   refresh: () => void,
 *   now?: () => number,
 *   setTimer?: (callback: () => void, ms: number) => any,
 *   clearTimer?: (timer: any) => void,
 * }} options
 *   `probe` comprueba que el servidor responde antes de recargar: sin conexión se conserva lo que
 *   hay en pantalla en lugar de cambiarlo por un error
 * @returns {{ onReturn: () => Promise<void>, markFresh: () => void, stop: () => void }}
 */
export function createReturnRefresher({
  isVisible,
  probe,
  refresh,
  now = Date.now,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (timer) => clearTimeout(timer),
}) {
  let freshAt = now();
  let checking = false;
  let stopped = false;
  let timer = null;

  const shouldRefresh = () => !stopped && isVisible() && now() - freshAt >= STALE_AFTER_MS;

  const attempt = async (retry) => {
    clearTimer(timer);
    timer = null;
    if (checking || !shouldRefresh()) return;

    checking = true;
    const reachable = await probe().catch(() => false);
    checking = false;

    // Mientras se comprobaba, la pestaña ha podido ocultarse o los datos recargarse a mano
    if (!shouldRefresh()) return;

    if (reachable) {
      freshAt = now();
      refresh();
    } else if (retry < RETRY_DELAYS_MS.length) {
      timer = setTimer(() => attempt(retry + 1), RETRY_DELAYS_MS[retry]);
    }
  };

  return {
    onReturn: () => attempt(0),
    markFresh: () => {
      freshAt = now();
    },
    stop: () => {
      stopped = true;
      clearTimer(timer);
    },
  };
}
