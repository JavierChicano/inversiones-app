import { useSyncExternalStore } from 'react';

/**
 * Reloj compartido: un único temporizador para todos los componentes que necesitan "ahora".
 *
 * Se expone como "external store" para `useSyncExternalStore`. En el servidor y durante la
 * hidratación vale `null` (no se puede fijar una hora en el HTML prerenderizado) y `Date.now()`
 * nunca se llama durante el render: solo al suscribirse y en cada tic.
 */

const listeners = new Set();
let snapshot = null;
let timer = null;

function tick() {
  const now = Date.now();
  snapshot = now - (now % 1000);
  // Siguiente tic justo después del próximo cambio de segundo
  timer = setTimeout(tick, 1000 - (now % 1000) + 5);
  for (const listener of listeners) listener();
}

function subscribe(listener) {
  listeners.add(listener);
  if (listeners.size === 1) tick();

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(timer);
      timer = null;
      // Sin suscriptores la hora deja de avanzar: no se reutiliza un valor antiguo al volver
      snapshot = null;
    }
  };
}

function getSnapshot() {
  return snapshot;
}

function getServerSnapshot() {
  return null;
}

function getMinuteSnapshot() {
  return snapshot === null ? null : snapshot - (snapshot % 60_000);
}

/**
 * Hora actual en ms desde epoch, redondeada al segundo y actualizada cada segundo.
 * @returns {number|null} `null` en el servidor y hasta que el componente se monta
 */
export function useNow() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Como `useNow`, pero redondeada al minuto: el componente solo se vuelve a pintar cuando cambia
 * el minuto. Para lo que no enseña segundos (la barra de navegación).
 * @returns {number|null}
 */
export function useNowMinute() {
  return useSyncExternalStore(subscribe, getMinuteSnapshot, getServerSnapshot);
}
