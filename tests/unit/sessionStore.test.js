import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  AUTH_TOKEN_KEY,
  AUTH_USER_KEY,
  SERVER_SESSION,
  clearSession,
  getServerSessionSnapshot,
  getSessionSnapshot,
  saveSession,
  subscribeToSession,
} from '@/lib/auth/sessionStore';

/** localStorage mínimo en memoria; `failWrites` simula un navegador con el almacenamiento bloqueado. */
class MemoryStorage {
  constructor() {
    this.items = new Map();
    this.failWrites = false;
  }

  getItem(key) {
    return this.items.has(key) ? this.items.get(key) : null;
  }

  setItem(key, value) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.items.set(key, String(value));
  }

  removeItem(key) {
    this.items.delete(key);
  }
}

const user = { id: 'u1', email: 'a@test.com', name: 'Ana' };
const previous = { window: globalThis.window, localStorage: globalThis.localStorage };

beforeAll(() => {
  globalThis.window = new EventTarget();
});

beforeEach(() => {
  globalThis.localStorage = new MemoryStorage();
});

afterAll(() => {
  for (const [name, value] of Object.entries(previous)) {
    if (value === undefined) delete globalThis[name];
    else globalThis[name] = value;
  }
});

describe('sessionStore', () => {
  test('el snapshot de servidor/hidratación no tiene sesión ni está hidratado', () => {
    expect(getServerSessionSnapshot()).toBe(SERVER_SESSION);
    expect(SERVER_SESSION).toEqual({ isHydrated: false, token: null, user: null });
  });

  test('sin datos devuelve una sesión vacía ya hidratada', () => {
    expect(getSessionSnapshot()).toEqual({ isHydrated: true, token: null, user: null });
  });

  test('guarda y lee la sesión en las claves que usa el resto de la app', () => {
    expect(saveSession('tok', user)).toBe(true);

    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe('tok');
    expect(JSON.parse(localStorage.getItem(AUTH_USER_KEY))).toEqual(user);
    expect(getSessionSnapshot()).toEqual({ isHydrated: true, token: 'tok', user });
  });

  test('devuelve la misma referencia mientras no cambia nada (requisito de useSyncExternalStore)', () => {
    saveSession('tok', user);
    const first = getSessionSnapshot();
    expect(getSessionSnapshot()).toBe(first);

    saveSession('tok', { ...user, name: 'Ana María' });
    const second = getSessionSnapshot();
    expect(second).not.toBe(first);
    expect(second.user.name).toBe('Ana María');
    expect(getSessionSnapshot()).toBe(second);
  });

  test('un token con usuario ausente o corrupto conserva el token y deja user a null', () => {
    localStorage.setItem(AUTH_TOKEN_KEY, 'tok');
    expect(getSessionSnapshot()).toEqual({ isHydrated: true, token: 'tok', user: null });

    localStorage.setItem(AUTH_USER_KEY, '{no es json');
    expect(getSessionSnapshot()).toEqual({ isHydrated: true, token: 'tok', user: null });

    localStorage.setItem(AUTH_USER_KEY, '"texto"');
    expect(getSessionSnapshot().user).toBeNull();
  });

  test('un usuario sin token no es una sesión', () => {
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    expect(getSessionSnapshot()).toEqual({ isHydrated: true, token: null, user: null });
  });

  test('clearSession borra ambas claves', () => {
    saveSession('tok', user);
    clearSession();

    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
    expect(localStorage.getItem(AUTH_USER_KEY)).toBeNull();
    expect(getSessionSnapshot().token).toBeNull();
  });

  test('avisa a los suscriptores al guardar y al borrar, pero no si no cambia nada', () => {
    let calls = 0;
    const unsubscribe = subscribeToSession(() => {
      calls += 1;
    });

    saveSession('tok', user);
    expect(calls).toBe(1);

    saveSession('tok', user);
    expect(calls).toBe(1);

    clearSession();
    expect(calls).toBe(2);

    unsubscribe();
    saveSession('tok2', user);
    expect(calls).toBe(2);
  });

  test('reacciona a cambios hechos en otra pestaña (evento storage) solo en sus claves', () => {
    let calls = 0;
    const unsubscribe = subscribeToSession(() => {
      calls += 1;
    });

    const storageEvent = (key) => Object.assign(new Event('storage'), { key });

    window.dispatchEvent(storageEvent('privacy-mode'));
    expect(calls).toBe(0);

    window.dispatchEvent(storageEvent(AUTH_TOKEN_KEY));
    window.dispatchEvent(storageEvent(AUTH_USER_KEY));
    window.dispatchEvent(storageEvent(null)); // localStorage.clear()
    expect(calls).toBe(3);

    unsubscribe();
  });

  test('si el navegador no deja escribir, saveSession devuelve false y no hay sesión', () => {
    localStorage.failWrites = true;

    expect(saveSession('tok', user)).toBe(false);
    expect(getSessionSnapshot().token).toBeNull();
  });

  test('sin localStorage accesible se comporta como sin sesión', () => {
    delete globalThis.localStorage;

    expect(getSessionSnapshot()).toEqual({ isHydrated: true, token: null, user: null });
    expect(saveSession('tok', user)).toBe(false);
    expect(() => clearSession()).not.toThrow();
  });
});
