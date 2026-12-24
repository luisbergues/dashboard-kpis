// Guardado automático de lo que se escribe: notas y apuntes privados.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';

// Un valor pendiente por id, cada uno con su reloj: escribir en otro lado no
// descarta lo anterior.
function createQueue(run, delay) {
  const pending = new Map();

  const cancel = (id) => {
    clearTimeout(pending.get(id)?.timer);
    pending.delete(id);
  };
  const fire = (id) => {
    const { value } = pending.get(id);
    cancel(id);
    run(id, value);
  };

  return {
    cancel,
    has: (id) => pending.has(id),
    schedule(id, value) {
      cancel(id);
      pending.set(id, { value, timer: setTimeout(() => fire(id), delay) });
    },
    flush() {
      [...pending.keys()].forEach(fire);
    },
  };
}

/** Llama `save(id, value)` `delay` ms después de la última tecla de cada id. */
export function useAutosave(save, delay = 600) {
  // Lo último renderizado, para poder guardar ya desmontado.
  const latest = useRef(save);
  useLayoutEffect(() => { latest.current = save; });
  const queue = useMemo(() => createQueue((id, value) => latest.current(id, value), delay), [delay]);

  // Al cerrar o tapar la pestaña, y al desmontarse, no se espera el reloj.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') queue.flush(); };
    window.addEventListener('pagehide', queue.flush);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', queue.flush);
      document.removeEventListener('visibilitychange', onHide);
      queue.flush();
    };
  }, [queue]);

  return queue;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Lo escrito que todavía no está confirmado. No es estado de React: tiene que
// poder leerse ya desmontado y sobrevivir a un cambio de pestaña.
export function createDraftBox() {
  const drafts = new Map();
  const sent = new Map();
  const failed = new Set();

  return {
    get: (id) => drafts.get(id),
    edit(id, value) { drafts.set(id, value); },

    discard(id) {
      drafts.delete(id);
      sent.delete(id);
      failed.delete(id);
    },

    // null si no hay nada que escribir.
    send(id, value, stored, write) {
      const base = sent.has(id) ? sent.get(id).value : stored;
      if (!failed.has(id) && same(value, base)) return null;
      const token = { value };
      sent.set(id, token);
      const settled = (ok) => {
        // Si ya salió otra escritura (con todo el texto), decide esa.
        if (sent.get(id) !== token) return;
        sent.delete(id);
        if (ok) failed.delete(id);
        else failed.add(id);
      };
      return write().then((result) => settled(result !== false), () => settled(false));
    },

    // Suelta los borradores que ya son iguales a lo guardado. Con una escritura
    // sin confirmar o fallida no: el eco local de RTDB se puede deshacer.
    settle(read, waiting) {
      drafts.forEach((draft, id) => {
        if (!sent.has(id) && !failed.has(id) && !waiting(id) && same(draft, read(id))) drafts.delete(id);
      });
    },
  };
}

/**
 * Borrador por id con guardado automático. Mientras haya borrador manda sobre lo
 * remoto; cuando lo remoto lo iguala se descarta y los cambios ajenos se ven.
 * `read(id)` da lo guardado y `save(id, value)` una promesa (false si falló).
 */
export function useDraftAutosave({ box, read, save, delay }) {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const queue = useAutosave((id, value) => {
    box.send(id, value, read(id), () => save(id, value))?.then(redraw);
  }, delay);

  useEffect(() => { box.settle(read, queue.has); });

  return {
    value: (id) => box.get(id) ?? read(id),
    edit(id, value) {
      box.edit(id, value);
      queue.schedule(id, value);
      redraw();
    },
    flush: queue.flush,
    discard(id) {
      queue.cancel(id);
      box.discard(id);
    },
  };
}
