import { parseStoredCurrency, parseStoredNavbarMarkets } from '../validation/preferences.js';
import { isSimulationOwner } from './simulationOwner.js';

/**
 * Datos del usuario que se devuelven al cliente (login, registro, verificación y preferencias).
 * Es lo que el navegador guarda como sesión, así que nunca incluye la contraseña.
 * @param {object} user - fila de `users`
 * @returns {{ id: string, email: string, name: string|null, currencyPreference: 'EUR'|'USD', navbarMarkets: string[]|null, simulationAccess?: true }}
 */
export function toPublicUser(user) {
  const publicUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    // Moneda principal del panel: 'EUR' salvo que el usuario haya elegido 'USD'
    currencyPreference: parseStoredCurrency(user.currencyPreference),
    // `null` = todos los mercados (valor por defecto)
    navbarMarkets: parseStoredNavbarMarkets(user.navbarMarkets),
  };

  // Solo la cuenta de SIMULATION_OWNER_EMAIL lo lleva: es lo que hace aparecer «Simulación IA» en
  // su menú. Al resto no se le envía ni el campo. Es solo para pintar el enlace: quien decide el
  // acceso es el servidor (app/simulacion/page.js y requireSimulationOwner).
  if (isSimulationOwner(user.email)) publicUser.simulationAccess = true;

  return publicUser;
}
