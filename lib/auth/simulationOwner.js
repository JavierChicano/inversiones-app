/**
 * Acceso a «Simulación IA» (/simulacion): una sección privada de una sola cuenta.
 *
 * El email de esa cuenta vive en la variable de entorno SIMULATION_OWNER_EMAIL y nunca llega al
 * navegador. Si la variable falta o está vacía, nadie tiene acceso.
 */

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/**
 * Indica si el email es el de la cuenta con acceso a la simulación.
 * @param {string|null|undefined} email - email del usuario ya autenticado (el de la base de datos)
 * @returns {boolean}
 */
export function isSimulationOwner(email) {
  const owner = normalizeEmail(process.env.SIMULATION_OWNER_EMAIL);
  return owner !== '' && normalizeEmail(email) === owner;
}
