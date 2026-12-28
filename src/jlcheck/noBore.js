// No-Bore (rangos "No Holes" del KCD) — misma cuenta que JL_Closets_Visual_NoBore_v13 (usuario, 2026-11-19).
// Sistema 32 mm estricto: agujero n a 20 + 32·(n − 1) mm del piso; panel de N agujeros = altura del agujero N
// (las mismas filas que chart32mm.js).
// Rangos de arriba hacia abajo: Top del primero = panel − 1"; Bot = agujero más alto del bloque perforado de abajo;
// el Top del rango siguiente = agujero más bajo de ese bloque − 1"; el último baja hasta 0".
import { mmToIn } from './fractions.js';

export const FIRST_HOLE_MM = 20;
export const HOLE_SPACING_MM = 32;
export const MIN_HOLES = 20;
export const MAX_HOLES = 95;
export const DEFAULT_HOLES = 76; // 95 1/4"
export const TOP_CLEAR_IN = 1;

export const holeMm = (n) => FIRST_HOLE_MM + (n - 1) * HOLE_SPACING_MM;
export const holeIn = (n) => mmToIn(holeMm(n));
export const panelIn = (totalHoles) => holeIn(totalHoles);

// Agujeros perforados: el de cada estante y, en los ajustables, los de arriba/abajo pedidos.
export function drilledHoles(shelves, totalHoles) {
  const set = new Set();
  for (const s of shelves) {
    set.add(s.index);
    if (s.type !== 'adjustable') continue;
    for (let i = 1; i <= (s.holesUp || 0); i++) if (s.index + i <= totalHoles) set.add(s.index + i);
    for (let i = 1; i <= (s.holesDown || 0); i++) if (s.index - i > 0) set.add(s.index - i);
  }
  return [...set].sort((a, b) => a - b);
}

// Bloques de agujeros contiguos, de abajo hacia arriba.
export function holeGroups(holes) {
  const groups = [];
  for (const h of holes) {
    const last = groups[groups.length - 1];
    if (last && h === last[last.length - 1] + 1) last.push(h);
    else groups.push([h]);
  }
  return groups;
}

// [{ top, bot }] en pulgadas, de arriba hacia abajo.
export function noHoleRanges(shelves, totalHoles) {
  if (!shelves.length) return [];
  const ranges = [];
  let top = panelIn(totalHoles) - TOP_CLEAR_IN;
  for (const g of holeGroups(drilledHoles(shelves, totalHoles)).reverse()) {
    const bot = holeIn(g[g.length - 1]);
    if (top > bot + 0.001) ranges.push({ top, bot });
    top = holeIn(g[0]) - TOP_CLEAR_IN;
  }
  if (top > 0.001) ranges.push({ top, bot: 0 });
  return ranges;
}

// Agujeros a distancias iguales entre start y end (sin incluirlos), redondeados al agujero más cercano.
export function distributeHoles(start, end, qty, totalHoles) {
  const [a, b] = start <= end ? [start, end] : [end, start];
  const step = (b - a) / (qty + 1);
  const out = [];
  for (let i = 1; i <= qty; i++) {
    const h = Math.round(a + step * i);
    if (h > 0 && h <= totalHoles && !out.includes(h)) out.push(h);
  }
  return out;
}
