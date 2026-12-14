import {
  findProviderStatus,
  recordProviderFailure,
  recordProviderSuccess,
} from '../repository/providerStatus.repository.js';

/** Clave del proveedor principal de precios en la tabla `provider_status` */
export const PRIMARY_PRICE_PROVIDER = 'alpaca';
const PRIMARY_PRICE_PROVIDER_NAME = 'Alpaca';

/**
 * El aviso "Usando el sistema de respaldo" sale cuando el proveedor principal falla de forma
 * reiterada: al menos 3 refrescos seguidos y 10 minutos desde el primero. Con el cron cada
 * 5 minutos eso es la tercera ejecución fallida; un fallo suelto no lo dispara.
 */
export const FALLBACK_ALERT_FAILURES = 3;
export const FALLBACK_ALERT_MS = 10 * 60 * 1000;

/**
 * Anota el resultado de consultar al proveedor principal en un refresco. Nunca lanza: llevar la
 * cuenta de su salud no puede estropear el refresco de precios.
 * @param {{ ok: boolean, reason?: string, now?: Date }} outcome
 */
export async function recordPriceFeedOutcome({ ok, reason, now = new Date() }) {
  try {
    if (ok) await recordProviderSuccess(PRIMARY_PRICE_PROVIDER, now);
    else await recordProviderFailure(PRIMARY_PRICE_PROVIDER, reason, now);
  } catch (error) {
    console.error('No se pudo anotar el estado del proveedor de precios:', error?.message || error);
  }
}

/**
 * Estado del suministro de precios para el aviso del panel.
 * @param {Date} [now]
 * @returns {Promise<{ usingFallback: boolean, provider: string, since: string|null, reason: string|null,
 *   consecutiveFailures: number, lastSuccessAt: string|null }>}
 */
export async function getPriceFeedStatus(now = new Date()) {
  const status = await findProviderStatus(PRIMARY_PRICE_PROVIDER);
  const failingSince = status?.failingSince ? new Date(status.failingSince) : null;
  const consecutiveFailures = Number(status?.consecutiveFailures) || 0;

  const usingFallback =
    consecutiveFailures >= FALLBACK_ALERT_FAILURES &&
    failingSince !== null &&
    now.getTime() - failingSince.getTime() >= FALLBACK_ALERT_MS;

  return {
    usingFallback,
    provider: PRIMARY_PRICE_PROVIDER_NAME,
    since: usingFallback ? failingSince.toISOString() : null,
    reason: usingFallback ? status.lastError || null : null,
    consecutiveFailures,
    lastSuccessAt: status?.lastSuccessAt ? new Date(status.lastSuccessAt).toISOString() : null,
  };
}
