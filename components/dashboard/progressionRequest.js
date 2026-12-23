const inFlight = new Map();

/**
 * Pide una serie de progresión (ver progressionRange.js), reutilizando la caché y, si ya hay una
 * petición igual en marcha, su respuesta.
 * @param {{ params: URLSearchParams, cacheKey: string }} request
 * @param {{ token: string, getCachedData: Function, setCachedData: Function, ttl: number }} options
 * @returns {Promise<{ progression?: Array, transactions?: Array }>}
 */
export async function fetchProgression({ params, cacheKey }, { token, getCachedData, setCachedData, ttl }) {
  const cached = getCachedData(cacheKey);
  if (cached) return cached;

  let pending = inFlight.get(cacheKey);
  if (!pending) {
    pending = fetch(`/api/dashboard/stats?${params.toString()}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => {
        if (!response.ok) throw new Error('Error al cargar progresion por rango');
        return response.json();
      })
      .finally(() => inFlight.delete(cacheKey));
    inFlight.set(cacheKey, pending);
  }

  const payload = await pending;
  setCachedData(cacheKey, payload, ttl);
  return payload;
}
