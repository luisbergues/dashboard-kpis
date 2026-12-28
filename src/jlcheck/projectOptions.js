// Proyectos de la Sheet para completar el nombre de un ESS o un IP.
import { shortProjectName } from '../utils/projectName';

const CLOSED = ['completed', 'cancelled'];
const lower = (value) => String(value ?? '').trim().toLowerCase();

/** Proyectos abiertos, una vez por SO; `mine` son los que tienen al usuario en ENG. */
export function projectOptions(rows, designerName) {
  const me = lower(designerName);
  const seen = new Set();
  const mine = [];
  const others = [];
  for (const row of rows || []) {
    const so = String(row?.so ?? '').trim();
    if (!so || seen.has(so) || CLOSED.includes(lower(row.status))) continue;
    seen.add(so);
    (me && lower(row.eng) === me ? mine : others).push({ so, name: shortProjectName(row.name) });
  }
  const byName = (a, b) => a.name.localeCompare(b.name) || a.so.localeCompare(b.so);
  return { mine: mine.sort(byName), others: others.sort(byName) };
}

// "SO12950 Smith": así lo escriben los ingenieros y así lo lee la corrección.
export const jobName = ({ so, name }) => `${/^so/i.test(so) ? so : `SO${so}`} ${name}`.trim();

export const projectFill = (kind, option) => (kind === 'ess' ? jobName(option) : option.name || jobName(option));
