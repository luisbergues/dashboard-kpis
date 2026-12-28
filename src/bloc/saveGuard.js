// Envuelve el store para la vista: avisa los fallos y no deja que un guardado
// tardío resucite algo borrado. Vive fuera del componente porque lleva estado
// que no se dibuja.

// Escrituras de texto que queda en un borrador hasta confirmarse.
const DRAFTS = {
  saveNote: (id, value) => ({ key: `note:${id}`, kind: 'note', name: String(value?.title ?? '').trim() }),
  savePrivateNotes: (project) => ({ key: `private:${project?.key}`, kind: 'private', name: project?.name || project?.so }),
};
const NOTE = 'note:';

const without = (pending, key) => Object.fromEntries(Object.entries(pending).filter(([k]) => k !== key));

// `setFailure` es el del estado del aviso: { seq, count, lost, pending } | null,
// donde `seq` es la escritura que falló, `lost` lo que no volvió a su campo y
// `pending` los borradores sin guardar (clave -> { seq, kind, name }, para que el
// aviso los nombre). Va en el estado para que cerrar el aviso también los olvide.
// `onWrite` recibe la promesa de cada escritura que sale.
export function createSaveGuard(setFailure, onWrite = () => {}) {
  let writes = 0;
  let bloc = null;
  // Notas con un borrado en vuelo: el eco local las saca, pero puede volver.
  const removing = new Set();
  // Último guardado bueno de cada borrador.
  const confirmed = new Map();

  const exists = (project, id, subId) => {
    const list = project ? bloc.projects[project.key]?.milestones : bloc.loose;
    const milestone = list?.[id];
    return Boolean(subId ? milestone?.subs?.[subId] : milestone);
  };
  // Un campo puede guardar al desmontarse porque borraron su hito: escribirle el
  // título a algo que ya no existe lo resucitaría.
  const stillThere = {
    saveNote: (id) => Boolean(bloc.notes[id]),
    patchMilestone: (project, id) => exists(project, id),
    patchSub: (project, id, subId) => exists(project, id, subId),
  };
  const deleted = (key, notes, inFlight) => {
    if (!key.startsWith(NOTE)) return false;
    const id = key.slice(NOTE.length);
    return !notes[id] && !inFlight.has(id);
  };

  const failed = (seq, draft) => {
    const key = draft?.key;
    // No queda esperando lo que ya se borró o ya se guardó después.
    const pin = key && !(confirmed.get(key) > seq) && !deleted(key, bloc.notes, removing);
    setFailure((now) => ({
      seq,
      count: (now?.count ?? 0) + 1,
      lost: now?.lost ?? [],
      pending: pin
        ? { ...now?.pending, [key]: { seq, kind: draft.kind, name: draft.name } }
        : now?.pending ?? {},
    }));
  };
  // Un guardado posterior que sale bien quita el aviso, salvo que quede un
  // borrador sin guardar o que nombre algo perdido: ese texto ya no está en
  // ningún otro lado.
  const saved = (seq, key) => {
    if (key) confirmed.set(key, seq);
    setFailure((now) => {
      if (!now) return now;
      const pending = key && now.pending[key]?.seq < seq ? without(now.pending, key) : now.pending;
      if (seq > now.seq && now.lost.length === 0 && Object.keys(pending).length === 0) return null;
      return pending === now.pending ? now : { ...now, pending };
    });
  };
  // Borrado en otro equipo: ese borrador ya no tiene dónde guardarse.
  const prune = (notes) => {
    const inFlight = new Set(removing);
    setFailure((now) => {
      const gone = Object.keys(now?.pending ?? {}).filter((key) => deleted(key, notes, inFlight));
      if (gone.length === 0) return now;
      const pending = gone.reduce(without, now.pending);
      const only = gone.some((key) => now.pending[key].seq === now.seq);
      if (only && now.lost.length === 0 && Object.keys(pending).length === 0) return null;
      return { ...now, pending };
    });
  };

  const track = (promise, draft) => {
    writes += 1;
    const seq = writes;
    onWrite(promise);
    return promise.then(
      (result) => { saved(seq, draft?.key); return result; },
      (err) => {
        console.error('No se pudo guardar en el bloc:', err);
        failed(seq, draft);
        return false;
      },
    );
  };

  // Borrar una nota se lleva su borrador pendiente.
  const removeNote = (action, id) => {
    removing.add(id);
    const done = action(id).then(
      (result) => {
        removing.delete(id);
        setFailure((now) => (now ? { ...now, pending: without(now.pending, NOTE + id) } : now));
        return result;
      },
      (err) => { removing.delete(id); throw err; },
    );
    return track(done);
  };

  return {
    seen(next) {
      bloc = next;
      prune(next.notes);
    },

    lost(title) {
      setFailure((now) => ({
        seq: writes,
        count: now?.count ?? 1,
        lost: [...(now?.lost ?? []), title],
        pending: now?.pending ?? {},
      }));
    },

    // Cada acción devuelve false si falla, para que un formulario pueda
    // recuperar lo escrito. createNote devuelve { id, saved } y el aviso cuelga
    // de `saved`.
    wrap: (store) => Object.fromEntries(Object.entries(store).map(([name, action]) => [
      name,
      (...args) => {
        if (stillThere[name] && !stillThere[name](...args)) return Promise.resolve(false);
        if (name === 'removeNote') return removeNote(action, ...args);
        const result = action(...args);
        return result.saved ? { ...result, saved: track(result.saved) } : track(result, DRAFTS[name]?.(...args));
      },
    ])),
  };
}
