import { parseStoredCurrency, parseStoredNavbarMarkets } from '../validation/preferences.js';

/**
 * Datos del usuario que se devuelven al cliente (login, registro, verificación y preferencias).
 * Es lo que el navegador guarda como sesión, así que nunca incluye la contraseña.
 * @param {object} user - fila de `users`
 * @returns {{ id: string, email: string, name: string|null, currencyPreference: 'EUR'|'USD', navbarMarkets: string[]|null }}
 */
export function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    // Moneda principal del panel: 'EUR' salvo que el usuario haya elegido 'USD'
    currencyPreference: parseStoredCurrency(user.currencyPreference),
    // `null` = todos los mercados (valor por defecto)
    navbarMarkets: parseStoredNavbarMarkets(user.navbarMarkets),
  };
}
