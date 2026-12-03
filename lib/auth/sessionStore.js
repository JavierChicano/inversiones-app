/**
 * Sesión del navegador (token + usuario) persistida en localStorage.
 *
 * Es la única fuente de verdad de la sesión en el cliente. Se expone como un "external store"
 * para `useSyncExternalStore`: el servidor y la hidratación ven siempre `SERVER_SESSION`
 * (sin sesión y `isHydrated: false`) y, justo después, React vuelve a renderizar con lo que hay
 * en localStorage. Así no hay desajustes de hidratación y `isHydrated` y la sesión cambian en el
 * mismo render: nunca se ve "hidratado pero sin sesión" por error.
 *
 * La cookie httpOnly `auth_token` (ver lib/auth/cookies.js) solo sirve para que el proxy deje
 * pasar a /dashboard; la mantiene alineada con este token el endpoint /api/auth/verify.
 */

export const AUTH_TOKEN_KEY = 'auth_token';
export const AUTH_USER_KEY = 'auth_user';

const CHANGE_EVENT = 'auth-session-change';

/** Snapshot del servidor y de la hidratación: todavía no se ha leído localStorage. */
export const SERVER_SESSION = Object.freeze({ isHydrated: false, token: null, user: null });

const NO_SESSION = Object.freeze({ isHydrated: true, token: null, user: null });

let cachedKey = null;
let cachedSnapshot = NO_SESSION;

function parseUser(raw) {
  if (!raw) return null;

  try {
    const user = JSON.parse(raw);
    return user && typeof user === 'object' ? user : null;
  } catch {
    return null;
  }
}

/**
 * Lee la sesión persistida. Devuelve la misma referencia mientras localStorage no cambie
 * (requisito de `useSyncExternalStore`). Un token sin usuario válido se devuelve con
 * `user: null`; lo repara la verificación contra el servidor.
 * @returns {{ isHydrated: true, token: string|null, user: object|null }}
 */
export function getSessionSnapshot() {
  let token = null;
  let rawUser = null;

  try {
    token = localStorage.getItem(AUTH_TOKEN_KEY);
    rawUser = localStorage.getItem(AUTH_USER_KEY);
  } catch {
    // localStorage no disponible (almacenamiento bloqueado): se trata como "sin sesión".
  }

  const key = `${token ?? ''}\n${rawUser ?? ''}`;
  if (key !== cachedKey) {
    cachedKey = key;
    cachedSnapshot = token ? { isHydrated: true, token, user: parseUser(rawUser) } : NO_SESSION;
  }

  return cachedSnapshot;
}

export function getServerSessionSnapshot() {
  return SERVER_SESSION;
}

/** Avisa a los suscriptores de esta pestaña de que deben releer la sesión. */
export function notifySessionChange() {
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * Suscripción a cambios de sesión: escrituras de esta pestaña (evento propio) y de otras
 * pestañas (evento `storage`), para que un login/logout se refleje en todas.
 */
export function subscribeToSession(callback) {
  const onStorage = (event) => {
    // `key === null` indica localStorage.clear()
    if (event.key === null || event.key === AUTH_TOKEN_KEY || event.key === AUTH_USER_KEY) {
      callback();
    }
  };

  window.addEventListener('storage', onStorage);
  window.addEventListener(CHANGE_EVENT, callback);

  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

/**
 * Guarda la sesión. Devuelve `false` si el navegador no permite escribir en localStorage.
 * @param {string} token
 * @param {object} user
 * @returns {boolean}
 */
export function saveSession(token, user) {
  const serializedUser = JSON.stringify(user);

  try {
    // No reescribir si no cambia nada: evita eventos `storage` y renders innecesarios.
    if (
      localStorage.getItem(AUTH_TOKEN_KEY) === token &&
      localStorage.getItem(AUTH_USER_KEY) === serializedUser
    ) {
      return true;
    }

    localStorage.setItem(AUTH_TOKEN_KEY, token);
    localStorage.setItem(AUTH_USER_KEY, serializedUser);
  } catch {
    return false;
  }

  notifySessionChange();
  return true;
}

/** Borra la sesión local. */
export function clearSession() {
  try {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
  } catch {
    // Sin acceso a localStorage no hay nada que borrar.
  }

  notifySessionChange();
}
