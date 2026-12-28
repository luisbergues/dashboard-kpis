// Normalización de lo que devuelve el modelo para Mi Bloc. No se confía en nada
// de la respuesta: lo que no tiene la forma esperada se descarta, así el
// cliente nunca escribe ni arma un link con basura.

const MAX_ACTIONS = 20;
const MAX_MILESTONES = 10;
const MAX_TITLE = 200;
const MAX_TEXT = 2000;
const MAX_MAIL = 5000;

const str = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const list = (raw, max) => (Array.isArray(raw) ? raw.filter(isObject).slice(0, max) : []);

// `YYYY-MM-DD` que existe en el calendario (2026-02-30 no).
export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

const date = (value) => (isDate(value) ? value : '');

// Hora local `YYYY-MM-DDTHH:MM:SS`, o ''. Se ignora lo que venga después (zona
// o milisegundos): al modelo se le pide hora local.
function dateTime(value) {
  const match = /^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?/.exec(str(value, 40));
  if (!match || !isDate(match[1])) return '';
  return `${match[1]}T${match[2]}:${match[3]}:${match[4] || '00'}`;
}

// Suma sobre UTC para que no dependa de la zona del servidor.
const shift = (iso, ms) => new Date(Date.parse(`${iso}Z`) + ms).toISOString().slice(0, 19);
const HOUR = 60 * 60 * 1000;

function toEvent(raw) {
  const title = str(raw.title, MAX_TITLE);
  const timed = dateTime(raw.start);
  const allDay = raw.allDay === true || !timed;
  // Con allDay se toma solo el día; sin él, una hora ilegible descarta el
  // evento en vez de volverlo de día completo.
  const day = str(raw.start, 40);
  const start = allDay ? date(raw.allDay === true ? day.slice(0, 10) : day) : timed;
  if (!title || !start) return null;

  // Calendar toma el fin de un día completo como exclusivo.
  let end = allDay ? date(str(raw.end, 40).slice(0, 10)) : dateTime(raw.end);
  if (!end || end <= start) {
    end = allDay ? shift(`${start}T00:00:00`, 24 * HOUR).slice(0, 10) : shift(start, HOUR);
  }
  return {
    kind: 'event',
    title,
    start,
    end,
    allDay,
    location: str(raw.location, MAX_TITLE),
    description: str(raw.description, MAX_TEXT),
  };
}

const normalizers = {
  milestone(raw, projectKeys) {
    const title = str(raw.title, MAX_TITLE);
    if (!title) return null;
    const projectKey = projectKeys.includes(raw.projectKey) ? raw.projectKey : 'loose';
    return { kind: 'milestone', projectKey, title, due: date(raw.due) };
  },
  event: toEvent,
  draft(raw) {
    const subject = str(raw.subject, MAX_TITLE);
    const body = str(raw.body, MAX_MAIL);
    if (!subject && !body) return null;
    const to = str(raw.to, MAX_TITLE);
    // Un nombre suelto no es un destinatario: se completa en Gmail.
    return { kind: 'draft', to: to.includes('@') ? to : '', subject, body };
  },
};

export function normalizeActions(raw, projectKeys) {
  return list(raw, MAX_ACTIONS)
    .map((item) => (Object.hasOwn(normalizers, item.kind) ? normalizers[item.kind](item, projectKeys) : null))
    .filter(Boolean);
}

// Un hito sugerido nunca queda con fecha pasada: se deja sin fecha.
export function normalizeMilestones(raw, today) {
  return list(raw, MAX_MILESTONES)
    .map((item) => ({
      title: str(item.title, MAX_TITLE),
      due: date(item.due) >= today ? item.due : '',
      why: str(item.why, MAX_TITLE),
    }))
    .filter((item) => item.title);
}

// El objeto JSON de la respuesta, aunque venga cercado o con texto alrededor.
// Truncado o ilegible da null.
export function parseModelJson(text) {
  const match = /\{[\s\S]*\}/.exec(String(text ?? ''));
  if (!match || /^\s*\[/.test(text)) return null;
  try {
    const value = JSON.parse(match[0]);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}
