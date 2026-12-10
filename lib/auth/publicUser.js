import { parseStoredNavbarMarkets } from '../validation/preferences.js';

/**
 * Datos del usuario que se devuelven al cliente (login, registro, verificación y preferencias).
 * Es lo que el navegador guarda como sesión, así que nunca incluye la contraseña.
 * @param {object} user - fila de `users`
 * @returns {{ id: string, email: string, name: string|null, currencyPreference: string|null, navbarMarkets: string[]|null }}
 */
export function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    currencyPreference: user.currencyPreference,
    // `null` = todos los mercados (valor por defecto)
    navbarMarkets: parseStoredNavbarMarkets(user.navbarMarkets),
  };
}
