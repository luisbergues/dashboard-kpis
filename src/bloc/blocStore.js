// Escrituras de Mi Bloc. Todo cae bajo bloc/{uid} y cada llamada es un solo
// update() multi-ruta: se tocan solo los campos que cambian (dos pestañas
// abiertas no se pisan el hito entero) y entra todo o nada.
// Los errores no se atrapan acá: suben para que la vista avise.
import { db, ref, update } from '../utils/firebase';
import { stripUndefined } from '../utils/stripUndefined';

const newId = () => crypto.randomUUID();
const text = (value) => String(value ?? '').trim();

// `project` null es una tarea suelta.
const milestonePath = (project, id) => (
  project ? `projects/${project.key}/milestones/${id}` : `loose/${id}`
);

// Copia de los datos de la Sheet: con ella el proyecto se puede seguir
// mostrando en Archivados cuando ya no esté asignado.
const projectInfo = (project) => (project ? {
  [`projects/${project.key}/so`]: project.so,
  [`projects/${project.key}/name`]: project.name,
  [`projects/${project.key}/install`]: project.install,
} : {});

// Un hito sin título deja de verse (normalizeMilestones lo descarta): un título
// en blanco no se escribe.
const cleanTitle = ({ title, ...rest }) => (
  text(title) ? { ...rest, title: text(title) } : rest
);

const fields = (base, values) => Object.fromEntries(
  Object.entries(stripUndefined(values)).map(([key, value]) => [`${base}/${key}`, value]),
);

export function createBlocStore(uid) {
  const write = async (patch) => {
    const clean = stripUndefined(patch);
    if (Object.keys(clean).length === 0) return;
    await update(ref(db, `bloc/${uid}`), clean);
  };

  return {
    // Devuelve los ids de lo agregado.
    async addMilestones(project, items) {
      const now = Date.now();
      // Los ids son aleatorios: el orden del lote lo conserva createdAt.
      const added = items
        .map((item) => ({ title: text(item.title), due: text(item.due) }))
        .filter((item) => item.title)
        .map((item, i) => [newId(), { ...item, done: false, createdAt: now + i }]);
      if (added.length === 0) return [];
      await write({
        ...projectInfo(project),
        ...Object.fromEntries(added.map(([id, item]) => [milestonePath(project, id), item])),
      });
      return added.map(([id]) => id);
    },

    async patchMilestone(project, id, patch) {
      const values = cleanTitle(stripUndefined(patch));
      // pinnedAt decide entre dos fijados en el mismo lugar, así que va y viene
      // con pos. Un hito hecho ya no ocupa posición.
      if (values.done === true || values.pos === null) Object.assign(values, { pos: null, pinnedAt: null });
      else if (values.pos !== undefined) values.pinnedAt = Date.now();
      await write(fields(milestonePath(project, id), values));
    },

    async removeMilestone(project, id) {
      await write({ [milestonePath(project, id)]: null });
    },

    async addSub(project, mId, title) {
      const clean = text(title);
      if (!clean) return;
      await write({
        [`${milestonePath(project, mId)}/subs/${newId()}`]: { title: clean, done: false, createdAt: Date.now() },
      });
    },

    async patchSub(project, mId, subId, patch) {
      await write(fields(`${milestonePath(project, mId)}/subs/${subId}`, cleanTitle(patch)));
    },

    async removeSub(project, mId, subId) {
      await write({ [`${milestonePath(project, mId)}/subs/${subId}`]: null });
    },

    async unpinAll(rows) {
      await write(Object.assign({}, ...rows
        .filter((row) => row.m.pos)
        .map((row) => fields(milestonePath(row.project, row.m.id), { pos: null, pinnedAt: null }))));
    },

    async setDelivered(project, delivered) {
      if (!project) return;
      await write({
        ...projectInfo(project),
        ...fields(`projects/${project.key}`, {
          delivered: Boolean(delivered),
          deliveredAt: delivered ? Date.now() : null,
        }),
      });
    },

    async savePrivateNotes(project, privateNotes) {
      if (!project) return;
      await write({ ...projectInfo(project), [`projects/${project.key}/privateNotes`]: privateNotes });
    },

    // No es async: el id tiene que estar antes de que el servidor confirme, que
    // sin conexión no pasa nunca.
    // createdAt se escribe solo acá: las reglas lo exigen, así que un saveNote
    // que llegue después de borrar la nota en otro equipo no la recrea.
    createNote() {
      const id = newId();
      const now = Date.now();
      return { id, saved: write({ [`notes/${id}`]: { title: '', body: '', createdAt: now, updated: now } }) };
    },

    async saveNote(id, { title, body }) {
      const values = stripUndefined({ title, body });
      if (Object.keys(values).length === 0) return;
      await write(fields(`notes/${id}`, { ...values, updated: Date.now() }));
    },

    async removeNote(id) {
      await write({ [`notes/${id}`]: null });
    },
  };
}
