// Guardado automático de lo que se escribe: notas y apuntes privados.
import { useEffect, useLayoutEffect, useMemo, useReducer } from 'react';

// Un valor pendiente por id, cada uno con su reloj: escribir en otro lado no
// descarta lo anterior.
function createQueue(delay) {
  const pending = new Map();
  let run;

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
    use(save) { run = save; },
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
  const queue = useMemo(() => createQueue(delay), [delay]);
  // El `save` del último render, que es el que vale ya desmontado.
  useLayoutEffect(() => { queue.use(save); });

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
  // Quienes están dibujando estos borradores: una confirmación puede llegar
  // cuando el campo que la pidió ya se desmontó y hay otro en su lugar.
  const listeners = new Set();
  const changed = () => listeners.forEach((listener) => listener());

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    get: (id) => drafts.get(id),
    // Los que tienen algo sin confirmar.
    ids: () => [...drafts.keys()],
    edit(id, value) {
      drafts.set(id, value);
      changed();
    },

    discard(id) {
      drafts.delete(id);
      sent.delete(id);
      failed.delete(id);
      changed();
    },

    send(id, value, stored, write) {
      const base = sent.has(id) ? sent.get(id).value : stored;
      if (!failed.has(id) && same(value, base)) {
        // Se volvió a lo guardado: sin soltar el borrador taparía lo remoto.
        if (!sent.has(id)) {
          drafts.delete(id);
          changed();
        }
        return;
      }
      const token = { value };
      sent.set(id, token);
      const settled = (ok) => {
        // Si ya salió otra escritura (con todo el texto), decide esa.
        if (sent.get(id) !== token) return;
        sent.delete(id);
        if (ok) {
          failed.delete(id);
          // Confirmado: lo guardado ya es esto, o algo más nuevo de otro equipo.
          if (same(drafts.get(id), value)) drafts.delete(id);
        } else failed.add(id);
        changed();
      };
      write().then((result) => settled(result !== false), () => settled(false));
    },

    // Suelta los borradores que ya son iguales a lo guardado. Con una escritura
    // sin confirmar o fallida no: el eco local de RTDB se puede deshacer.
    settle(read, waiting) {
      const before = drafts.size;
      drafts.forEach((draft, id) => {
        if (!sent.has(id) && !failed.has(id) && !waiting(id) && same(draft, read(id))) drafts.delete(id);
      });
      if (drafts.size < before) changed();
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
    box.send(id, value, read(id), () => save(id, value));
  }, delay);
  useEffect(() => box.subscribe(redraw), [box]);

  useEffect(() => { box.settle(read, queue.has); });

  return {
    value: (id) => box.get(id) ?? read(id),
    edit(id, value) {
      box.edit(id, value);
      queue.schedule(id, value);
    },
    flush: queue.flush,
    // Suelta solo el reloj: el borrador queda por si hay que volver atrás.
    cancel: queue.cancel,
  };
}
