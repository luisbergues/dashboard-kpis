// Lógica pura de Mi Bloc: sin React ni RTDB, para poder testearla entera.
// `bloc` llega crudo de bloc/{uid}: cualquier parte puede faltar o ser null, y
// las listas son objetos indexados por id.
import { differenceInCalendarDays, format } from 'date-fns';
import { parseInstallDateLocal } from '../utils/dateFormat';
import { sanitizeFirebaseKey } from '../utils/firebaseKeys';

const text = (value) => String(value ?? '').trim();
const lower = (value) => text(value).toLowerCase();

const entries = (obj) => Object.entries(obj || {}).filter(([, v]) => v && typeof v === 'object');

// Orden de carga. El id desempata porque las push keys son cronológicas
// (comparadas por código de carácter, no por idioma).
const byCreation = (a, b) => a.createdAt - b.createdAt || Number(a.id > b.id) - Number(a.id < b.id);

// Las escrituras van por ruta, así que un hito borrado puede dejar un resto sin
// título (p. ej. un `done` que llegó tarde): eso no se muestra.
const titled = (obj) => entries(obj).filter(([, v]) => text(v.title));

const normalizeBase = (id, raw) => ({
  id,
  title: String(raw.title),
  done: Boolean(raw.done),
  createdAt: Number(raw.createdAt) || 0,
});

export function normalizeMilestones(obj) {
  return titled(obj).map(([id, raw]) => ({
    ...normalizeBase(id, raw),
    due: text(raw.due),
    ...(raw.pos ? { pos: Number(raw.pos), pinnedAt: Number(raw.pinnedAt) || 0 } : {}),
    subs: titled(raw.subs).map(([subId, sub]) => normalizeBase(subId, sub)).sort(byCreation),
  })).sort(byCreation);
}

// La Sheet es texto libre y el parser de fechas acepta cosas como "12/30" o
// "Week 5" como año 2001: eso es "sin fecha", no un proyecto atrasado 25 años.
function toIsoDate(raw) {
  const d = raw ? parseInstallDateLocal(raw) : null;
  return d && d.getFullYear() >= 2010 ? format(d, 'yyyy-MM-dd') : '';
}

// Sin fecha va al final. Las fechas ISO se ordenan como texto.
const compareDates = (a, b) => (a && b ? a.localeCompare(b) : Number(!a) - Number(!b));
const byInstall = (a, b) => compareDates(a.install, b.install) || a.name.localeCompare(b.name);

// Estados de la Sheet que cierran un proyecto. El valor es también el motivo
// que muestra Archivados (`bloc.reason.*`); '' si el proyecto sigue abierto.
const CLOSED_STATUSES = ['completed', 'cancelled'];
const closedStatus = (row) => CLOSED_STATUSES.find((s) => s === lower(row?.status)) || '';

// SO -> fila de la Sheet de los proyectos propios. Si el SO está repetido gana
// la primera fila sin cerrar, para no archivar un trabajo todavía abierto.
function assignedRows(priorityAnalysis, designer) {
  const rows = new Map();
  for (const row of priorityAnalysis) {
    const key = sanitizeFirebaseKey(row?.so);
    if (!key || lower(row.eng) !== designer) continue;
    if (!rows.has(key) || (closedStatus(rows.get(key)) && !closedStatus(row))) rows.set(key, row);
  }
  return rows;
}

export function buildBlocProjects({ priorityAnalysis, bloc, designerName }) {
  const active = [];
  const archived = [];
  const designer = lower(designerName);
  // Sin nombre no se puede saber qué está asignado: mejor nada que archivar todo.
  if (!designer) return { active, archived };

  const sheet = priorityAnalysis || [];
  const saved = Object.fromEntries(entries(bloc?.projects));
  const rows = assignedRows(sheet, designer);

  for (const key of new Set([...rows.keys(), ...Object.keys(saved)])) {
    const row = rows.get(key);
    const stored = saved[key] || {};
    const project = {
      key,
      so: text(row ? row.so : stored.so) || key,
      name: text(row ? row.name : stored.name),
      designer: text(row?.designer),
      install: toIsoDate(row ? row.install : stored.install),
      privateNotes: String(stored.privateNotes ?? ''),
      delivered: Boolean(stored.delivered),
      deliveredAt: stored.deliveredAt || null,
      archivedReason: '',
      milestones: normalizeMilestones(stored.milestones),
    };
    const hasData = project.delivered || Boolean(text(project.privateNotes)) || project.milestones.length > 0;
    // Con la Sheet sin cargar no se puede afirmar que algo dejó de estar asignado.
    const unassigned = !row && sheet.length > 0;
    const closed = closedStatus(row);

    if (!hasData && (!row || closed)) continue;

    if (project.delivered) project.archivedReason = 'delivered';
    else if (closed) project.archivedReason = closed;
    else if (unassigned) project.archivedReason = 'unassigned';

    (project.archivedReason ? archived : active).push(project);
  }

  active.sort(byInstall);
  archived.sort((a, b) => (b.deliveredAt || 0) - (a.deliveredAt || 0) || byInstall(a, b));
  return { active, archived };
}

// Los fijados se reinsertan sobre el orden automático en el orden en que se
// movieron (del más viejo al más nuevo): así el último movido cae justo donde se
// soltó (`pos - 1`, o al final si la lista se achicó) aunque haya otros fijados.
function applyPins(rows) {
  const result = rows.filter((r) => !r.m.pos);
  rows.filter((r) => r.m.pos)
    .sort((a, b) => (a.m.pinnedAt || 0) - (b.m.pinnedAt || 0))
    .forEach((row) => result.splice(Math.min(row.m.pos - 1, result.length), 0, row));
  return result;
}

export function orderMilestones(active, loose, today = new Date()) {
  const toRow = (m, project) => {
    const due = toIsoDate(m.due);
    const eff = due || project?.install || '';
    return {
      m,
      project,
      eff,
      days: eff ? differenceInCalendarDays(parseInstallDateLocal(eff), today) : null,
      inherited: !due && Boolean(eff),
    };
  };

  // Se arma ya en orden de prioridad (instalación; las sueltas al final) y de
  // carga: como sort es estable, solo queda ordenar por fecha.
  const auto = [
    ...[...(active || [])].sort(byInstall).flatMap((p) => p.milestones.map((m) => toRow(m, p))),
    ...(loose || []).map((m) => toRow(m, null)),
  ].sort((a, b) => compareDates(a.eff, b.eff));

  return [...applyPins(auto.filter((r) => !r.m.done)), ...auto.filter((r) => r.m.done)];
}

const TAB_FILTERS = {
  pend: (r) => !r.m.done,
  week: (r) => !r.m.done && r.days !== null && r.days <= 7,
  late: (r) => !r.m.done && r.days !== null && r.days < 0,
  done: (r) => r.m.done,
};

export function filterRows(rows, { tab, projectKey, q }) {
  const needle = lower(q);
  return rows.filter((r) => (
    TAB_FILTERS[tab](r)
    && (!projectKey || (r.project ? r.project.key : 'loose') === projectKey)
    && (!needle || lower(r.m.title).includes(needle) || lower(r.project?.name).includes(needle))
  ));
}

// `toIndex` es el índice (base 0) donde se soltó; devuelve el `pos` a guardar.
export function pinPosition(rows, toIndex) {
  const pending = rows.filter((r) => !r.m.done).length;
  return Math.max(1, Math.min(toIndex + 1, pending));
}

/**
 * Nivel de urgencia de un hito pendiente, para elegir su color.
 *
 * @param {number|null} days Días de calendario desde hoy hasta la fecha
 *   efectiva del hito (negativo = vencido; null = sin fecha).
 * @returns {'none'|'hot'|'warm'|'ok'}
 *   'none' sin fecha; 'hot' vencido o hasta 7 días (rojo);
 *   'warm' hasta 21 días (ámbar); 'ok' más de 21 días (verde).
 */
export function urgency(days) {
  // Sin fecha no hay urgencia. `Number.isFinite` cubre de una null, undefined
  // y NaN: cualquier cosa que no sea un número usable cae en 'none'.
  if (!Number.isFinite(days)) return 'none';
  // Los umbrales son inclusivos y el vencido entra en 'hot' (days negativo).
  if (days <= 7) return 'hot';
  if (days <= 21) return 'warm';
  return 'ok';
}

export function progress(milestones) {
  const total = milestones.length;
  const done = milestones.filter((m) => m.done).length;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}
