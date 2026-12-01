// Quienes pueden aparecer en el <select> "Assign ENG" de Pipeline.
//
// La lista salia de /team/engineers o, sin ese nodo, del literal de
// engineers.js, y ninguno de los dos se enteraba de que a alguien le
// revocaron el acceso (Joaquin, Santiago) o de que nunca tuvo usuario
// (Josema). La fuente de verdad son los perfiles de /users: aprobados y con
// un rol de ingenieria.
const ENGINEER_ROLES = ['engineer', 'engineer_nester', 'engineer-admin'];

/**
 * @param {Object<string, {designerName?: string, role?: string, status?: string}>} users
 *   el nodo /users tal cual lo devuelve RTDB (uid -> perfil)
 * @returns {string[]} nombres ordenados, sin repetidos
 */
export function getAssignableEngineers(users) {
  const names = Object.values(users || {})
    .filter(u => u && u.status === 'approved' && ENGINEER_ROLES.includes(u.role))
    .map(u => String(u.designerName || '').trim())
    .filter(Boolean);
  return [...new Set(names)].sort();
}
