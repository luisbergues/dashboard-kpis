// Envuelve el store para la vista: avisa los fallos y no deja que un guardado
// tardío resucite algo borrado. Vive fuera del componente porque lleva estado
// que no se dibuja.

// `setFailure` es el del estado del aviso: { seq, count, lost } | null, donde
// `seq` es la escritura que falló y `lost` lo que no volvió a su campo.
export function createSaveGuard(setFailure) {
  let writes = 0;
  let bloc = null;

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

  const failed = (seq) => setFailure((now) => ({ seq, count: (now?.count ?? 0) + 1, lost: now?.lost ?? [] }));
  // Un guardado posterior que sale bien quita el aviso, salvo que nombre algo
  // perdido: ese texto ya no está en ningún otro lado.
  const saved = (seq) => setFailure((now) => (now && seq > now.seq && now.lost.length === 0 ? null : now));

  const track = (promise) => {
    writes += 1;
    const seq = writes;
    return promise.then(
      (result) => { saved(seq); return result; },
      (err) => {
        console.error('No se pudo guardar en el bloc:', err);
        failed(seq);
        return false;
      },
    );
  };

  return {
    seen(next) { bloc = next; },

    lost(title) {
      setFailure((now) => ({ seq: writes, count: now?.count ?? 1, lost: [...(now?.lost ?? []), title] }));
    },

    // Cada acción devuelve false si falla, para que un formulario pueda
    // recuperar lo escrito. createNote devuelve { id, saved } y el aviso cuelga
    // de `saved`.
    wrap: (store) => Object.fromEntries(Object.entries(store).map(([name, action]) => [
      name,
      (...args) => {
        if (stillThere[name] && !stillThere[name](...args)) return Promise.resolve(false);
        const result = action(...args);
        return result.saved ? { ...result, saved: track(result.saved) } : track(result);
      },
    ])),
  };
}
