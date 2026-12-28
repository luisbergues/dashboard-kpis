// Trabajo en curso y avances con nombre de las herramientas de JL Check. Quedan en
// este navegador (IndexedDB) y separados por usuario: la compu puede ser compartida.
// Un registro por avance, para que dos pestañas del navegador no se pisen la lista.
const DB_NAME = 'jl-check-tools';
const STORE = 'items';

let opening = null;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

async function run(mode, action) {
  const tx = (await open()).transaction(STORE, mode);
  const request = action(tx.objectStore(STORE));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const browserBackend = {
  get: (key) => run('readonly', (s) => s.get(key)),
  put: (key, value) => run('readwrite', (s) => s.put(value, key)),
  remove: (key) => run('readwrite', (s) => s.delete(key)),
  // Las claves son textos: \uffff cierra el rango de las que empiezan con el prefijo.
  list: (prefix) => run('readonly', (s) => s.getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`))),
};

// Sin almacenamiento (modo privado, disco lleno) las herramientas siguen andando:
// leer da vacío y guardar da false, para que la pantalla avise.
const orElse = (fallback, action) => async (...args) => {
  try {
    return await action(...args);
  } catch (error) {
    console.warn('JL Check: el navegador no deja guardar datos:', error?.message || error);
    return fallback;
  }
};

export function createToolStore(uid, backend = browserBackend) {
  const workKey = (kind) => `${uid}|work|${kind}`;
  const draftPrefix = (kind) => `${uid}|draft|${kind}|`;
  const draftKey = (kind, name) => draftPrefix(kind) + name.trim().toLowerCase();

  return {
    getWork: orElse(null, async (kind) => (await backend.get(workKey(kind))) || null),
    saveWork: orElse(false, async (kind, data) => { await backend.put(workKey(kind), data); return true; }),
    clearWork: orElse(false, async (kind) => { await backend.remove(workKey(kind)); return true; }),
    listDrafts: orElse([], async (kind) => (
      (await backend.list(draftPrefix(kind))).sort((a, b) => b.savedAt - a.savedAt)
    )),
    // Mismo nombre en la misma herramienta: se reemplaza.
    saveDraft: orElse(false, async (kind, name, data) => {
      await backend.put(draftKey(kind, name), { name: name.trim(), savedAt: Date.now(), data });
      return true;
    }),
    deleteDraft: orElse(false, async (kind, name) => { await backend.remove(draftKey(kind, name)); return true; }),
  };
}
