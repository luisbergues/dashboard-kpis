// Escrituras que el servidor todavía no confirmó. Sin conexión, update() de
// RTDB no se resuelve nunca: lo escrito se ve en pantalla pero vive solo en la
// memoria de esta página.
// Es del módulo y no de la vista: al salir de Mi Bloc, Firebase las sigue
// teniendo, y al volver hay que seguir diciéndolo.
import { useSyncExternalStore } from 'react';
import { holdUnload } from './unloadGuard';

// Menos que esto es una red lenta y no vale la pena decirlo.
export const SLOW_MS = 3000;

const writes = new Set(); // { uid, slow }
const listeners = new Set();
const changed = () => listeners.forEach((listener) => listener());

export function trackWrite(uid, promise) {
  const write = { uid, slow: false };
  const release = holdUnload();
  const timer = setTimeout(() => { write.slow = true; changed(); }, SLOW_MS);
  const settled = () => {
    clearTimeout(timer);
    writes.delete(write);
    release();
    changed();
  };
  writes.add(write);
  changed();
  promise.then(settled, settled);
}

export function subscribeWrites(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 'none' | 'pending' | 'slow' (alguna lleva más de SLOW_MS). */
export function writeStatus(uid) {
  const own = [...writes].filter((write) => write.uid === uid);
  if (own.length === 0) return 'none';
  return own.some((write) => write.slow) ? 'slow' : 'pending';
}

export const useWriteStatus = (uid) => useSyncExternalStore(subscribeWrites, () => writeStatus(uid));
