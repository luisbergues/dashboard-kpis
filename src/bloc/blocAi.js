// Pedidos a la IA de Mi Bloc y las propuestas que vuelven. Acá no se escribe
// nada: cada propuesta espera el clic del usuario.
import { useEffect, useReducer } from 'react';
import { format } from 'date-fns';
import { authHeaders } from '../utils/firebase';

// Pasado esto se avisa en vez de dejar el botón ocupado para siempre.
const TIMEOUT_MS = 45000;

// 403 es una cuenta sin permiso para la IA: para el usuario, no está disponible.
// 413 (pedido) y 422 (respuesta) son lo mismo para el usuario: demasiado texto.
const ERROR_KINDS = { 413: 'tooLong', 422: 'tooLong', 429: 'busy', 403: 'unavailable', 503: 'unavailable' };

async function post(payload, language) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch('/api/bloc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({ ...payload, today: format(new Date(), 'yyyy-MM-dd'), language }),
      signal: controller.signal,
    });
    if (!res.ok) throw Object.assign(new Error(`/api/bloc ${res.status}`), { kind: ERROR_KINDS[res.status] });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const proposals = (actions) => (Array.isArray(actions) ? actions.map((action) => ({ action })) : []);

export async function askNoteActions({ text, projects, author, language }) {
  const data = await post({
    mode: 'note',
    text,
    author,
    projects: projects.map((p) => ({ key: p.key, name: p.name || p.so, install: p.install })),
  }, language);
  return { summary: data.summary || '', items: proposals(data.actions) };
}

export async function askMilestones({ project, privateNotes, language }) {
  const data = await post({
    mode: 'milestones',
    project: {
      name: project.name || project.so,
      install: project.install,
      // Recortado para no pasar el tope de tamaño del endpoint.
      privateNotes: privateNotes.slice(0, 4000),
      milestones: project.milestones.slice(0, 100).map((m) => ({ title: m.title.slice(0, 200), due: m.due })),
    },
  }, language);
  return { summary: '', items: proposals(data.milestones?.map((m) => ({ ...m, kind: 'milestone' }))) };
}

const sameMilestone = (a, b) => (
  a.action.kind === 'milestone' && b.action.kind === 'milestone'
  && a.action.title === b.action.title && a.action.due === b.action.due
);
const sameTarget = (a, b) => a.action.projectKey === b.action.projectKey;

// Empareja las propuestas nuevas con las anteriores, cada anterior una sola vez:
// la misma tarea en dos proyectos son dos tarjetas distintas.
function carryOver(history, fresh) {
  const used = new Set();
  const take = (old) => {
    if (old) used.add(old);
    return old;
  };
  const free = (item) => history.filter((old) => !used.has(old) && sameMilestone(old, item));

  // Primero las del mismo proyecto, y entre ellas la ya agregada.
  const exact = fresh.map((item) => {
    const same = free(item).filter((old) => sameTarget(old, item));
    return take(same.find((old) => old.state) ?? same[0]);
  });
  // Después, por si la IA cambió el proyecto: una agregada en otro, salvo que
  // para este haya quedado una propuesta sin agregar.
  return fresh.map((item, i) => {
    if (exact[i]) return exact[i];
    const pending = history.some((old) => !old.state && sameMilestone(old, item) && sameTarget(old, item));
    return (!pending && take(free(item).find((old) => old.state))) || item;
  });
}

/**
 * Propuestas por id (nota o proyecto): así una respuesta que llega tarde queda
 * en quien la pidió. Vive fuera del estado de React para que lo ya agregado
 * siga marcado aunque la vista se desmonte.
 */
export function createAiBox() {
  const results = new Map();
  const listeners = new Set();
  const changed = () => listeners.forEach((listener) => listener());

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    get: (id) => results.get(id),

    // Lo que ya se veía queda hasta que llegue una respuesta buena. `history`
    // guarda las propuestas anteriores: un hito ya agregado vuelve como el
    // mismo objeto, marcado, y no como uno nuevo que se pueda agregar otra vez.
    async ask(id, request) {
      const before = results.get(id);
      if (before?.status === 'busy') return;
      results.set(id, { ...before, status: 'busy' });
      changed();
      try {
        const answer = await request();
        const history = before?.history ?? [];
        const items = carryOver(history, answer.items);
        results.set(id, {
          status: 'done',
          summary: answer.summary,
          items,
          history: [...history, ...items.filter((item) => !history.includes(item))],
        });
      } catch (err) {
        results.set(id, { ...before, status: 'error', error: err?.kind || 'other' });
      }
      changed();
    },

    // Para cuando no hay nada que pedir (nota vacía).
    fail(id, error) {
      results.set(id, { ...results.get(id), status: 'error', error });
      changed();
    },

    retarget(item, target) {
      item.target = target;
      changed();
    },

    // El estado se marca antes de escribir: el segundo clic de un doble clic ya
    // lo encuentra. Si la escritura falla vuelve a estar disponible.
    // `savedIn` es dónde se guardó: la tarjeta lo sigue mostrando aunque ese
    // proyecto se archive después. `write` devuelve los ids de lo agregado.
    async add(item, write, savedIn) {
      if (item.state) return;
      item.savedIn = savedIn;
      item.state = 'saving';
      changed();
      let ids;
      try { ids = await write(); } catch { ids = false; }
      item.milestoneId = ids?.[0];
      item.state = ids === false ? undefined : 'done';
      changed();
    },

    // Si el hito agregado se borró, la propuesta se puede volver a agregar.
    // `exists(key, id)` con key 'loose' para las tareas sueltas.
    prune(exists) {
      const gone = [...results.values()]
        .flatMap(({ history = [] }) => history)
        .filter((item) => item.state === 'done' && item.milestoneId && !exists(item.savedIn.key, item.milestoneId));
      if (gone.length === 0) return;
      gone.forEach((item) => { item.state = undefined; });
      changed();
    },
  };
}

// `exists`: ver `prune`. Sin él no se revisa.
export function useAiBox(box, exists) {
  const [, redraw] = useReducer((n) => n + 1, 0);
  useEffect(() => box.subscribe(redraw), [box]);
  useEffect(() => { if (exists) box.prune(exists); });
  return box;
}
