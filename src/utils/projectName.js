// Sheet Name cells arrive as "Cliente:[SO#] Nombre" (e.g. "Chris
// Jaensch:[12112] Chris Jaensch"); views show only the client part.
// PapaParse hands back a number for purely-numeric cells, hence String(?? '').
export const shortProjectName = (name) => String(name ?? '').split(':')[0].trim();

// Algunas celdas llegan sin los dos puntos: "Jenna Huhn[12795] Jenna Huhn -
// ADD ON". shortProjectName no encuentra ':' y la vista mostraba el SO y el
// nombre repetido. Esta funcion se aplica al parsear la hoja (sheetParser.js)
// y deja "Jenna Huhn - ADD ON".
//
// El formato normal "Cliente:[SO] Nombre" NO se toca: shortProjectName ya lo
// muestra bien y ProjectDetailView lee la parte de despues del ':'.
export function cleanProjectName(rawName, so) {
  const name = String(rawName ?? '').trim();
  const tag = `[${String(so ?? '').trim()}]`;
  const at = name.indexOf(tag);
  if (tag === '[]' || at === -1) return name;

  const before = name.slice(0, at).trim();
  if (before.endsWith(':')) return name;
  const after = name.slice(at + tag.length).trim();
  if (!before) return after || name;
  if (!after) return before;
  // El prefijo es el mismo nombre que ya viene despues del SO: se descarta.
  if (after.toLowerCase().startsWith(before.toLowerCase())) return after;
  return `${before} ${after}`;
}
