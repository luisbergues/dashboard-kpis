import { describe, it, expect } from 'vitest';
import {
  buildBlocProjects, normalizeMilestones, orderMilestones, filterRows, pinPosition, progress,
} from '../blocModel';

const today = new Date(2026, 11, 24);

const row = (so, extra = {}) => ({ so, name: `Proyecto ${so}`, install: '', eng: 'Luis', status: 'Engineering', ...extra });
const build = (priorityAnalysis, bloc = null, designerName = 'Luis') =>
  buildBlocProjects({ priorityAnalysis, bloc, designerName });
const ms = (title, extra = {}) => ({ title, due: '', done: false, createdAt: 1, ...extra });
const keys = (list) => list.map((p) => p.key);

describe('buildBlocProjects', () => {
  it('solo proyectos cuyo ENG coincide', () => {
    const { active } = build([row('1', { eng: ' luis ' }), row('2', { eng: 'Jose' }), row('3', { eng: undefined })]);
    expect(keys(active)).toEqual(['1']);
  });

  it('designerName vacio no lista nada', () => {
    const bloc = { projects: { 9: { so: '9', privateNotes: 'x' } } };
    expect(build([row('1', { eng: '' })], bloc, '  ')).toEqual({ active: [], archived: [] });
    expect(build([row('1')], null, null).active).toEqual([]);
  });

  it('SO repetido aparece una vez', () => {
    expect(keys(build([row('1'), row('1')]).active)).toEqual(['1']);
  });

  it('SO repetido: la fila activa gana a la Completed', () => {
    const { active, archived } = build([row('1', { status: 'Completed' }), row('1')]);
    expect(keys(active)).toEqual(['1']);
    expect(archived).toEqual([]);
  });

  it("SO '123/4' usa key '123_4', SO numerico vale y fila sin SO se ignora", () => {
    const { active } = build([row('123/4'), row(55), row(''), row(undefined), null]);
    expect(active.map((p) => [p.key, p.so])).toEqual([['123_4', '123/4'], ['55', '55']]);
  });

  it('forma del proyecto sin datos en el bloc', () => {
    expect(build([row('1')]).active[0]).toEqual({
      key: '1', so: '1', name: 'Proyecto 1', designer: '', install: '', privateNotes: '',
      delivered: false, deliveredAt: null, archivedReason: '', milestones: [],
    });
    expect(build([row('1', { designer: 'Ana' })]).active[0].designer).toBe('Ana');
  });

  it.each([
    ['TBD', ''], ['', ''], [undefined, ''], ['12/30', ''], ['Week 5', ''],
    ['12/30/2026', '2026-12-30'], ['2026-12-30', '2026-12-30'],
  ])('install %s -> "%s"', (install, expected) => {
    expect(build([row('1', { install })]).active[0].install).toBe(expected);
  });

  it('activos ordenados por instalacion, sin fecha al final', () => {
    const { active } = build([
      row('a', { install: 'TBD' }), row('b', { install: '1/5/2027' }), row('c', { install: '12/30/2026' }),
    ]);
    expect(keys(active)).toEqual(['c', 'b', 'a']);
  });

  it('para asignados gana el nombre e instalacion de la Sheet', () => {
    const bloc = { projects: { 1: { so: '1', name: 'Viejo', install: '2026-01-01', privateNotes: 'n' } } };
    const [p] = build([row('1', { install: 'TBD' })], bloc).active;
    expect([p.name, p.install, p.privateNotes]).toEqual(['Proyecto 1', '', 'n']);
  });

  it('completed con datos va a archived; sin datos no aparece', () => {
    const bloc = {
      projects: {
        1: { milestones: { m: ms('x') } },
        2: { privateNotes: 'apunte' },
        3: { privateNotes: '  ', milestones: { m: { done: true } } },
      },
    };
    const rows = ['1', '2', '3', '4'].map((so) => row(so, { status: 'COMPLETED ' }));
    const { active, archived } = build(rows, bloc);
    expect(active).toEqual([]);
    expect(archived.map((p) => [p.key, p.archivedReason])).toEqual([['1', 'completed'], ['2', 'completed']]);
  });

  it('cancelled con datos va a archived con su motivo; sin datos no aparece', () => {
    const bloc = { projects: { 1: { milestones: { m: ms('x') } }, 3: { delivered: true, deliveredAt: 5 } } };
    const rows = ['1', '2', '3'].map((so) => row(so, { status: ' Cancelled' }));
    const { active, archived } = build(rows, bloc);
    expect(active).toEqual([]);
    expect(archived.map((p) => [p.key, p.archivedReason])).toEqual([['3', 'delivered'], ['1', 'cancelled']]);
  });

  it('SO repetido: la fila activa gana a la Cancelled', () => {
    const { active, archived } = build([row('1', { status: 'Cancelled' }), row('1')]);
    expect(keys(active)).toEqual(['1']);
    expect(archived).toEqual([]);
  });

  it('delivered gana sobre completed y sobre unassigned', () => {
    const bloc = { projects: { 1: { delivered: true, deliveredAt: 5 }, 2: { delivered: true, deliveredAt: 9 } } };
    const { active, archived } = build([row('1', { status: 'Completed' })], bloc);
    expect(active).toEqual([]);
    expect(archived.map((p) => [p.key, p.archivedReason])).toEqual([['2', 'delivered'], ['1', 'delivered']]);
  });

  it("guardado que ya no esta asignado va a archived 'unassigned' con nombre e instalacion guardados", () => {
    const bloc = { projects: { 7: { so: '7', name: 'Cocina', install: '2027-02-01', privateNotes: 'n' } } };
    const { active, archived } = build([row('7', { eng: 'Jose', name: 'Otro' })], bloc);
    expect(active).toEqual([]);
    expect(archived).toHaveLength(1);
    expect(archived[0]).toMatchObject({ so: '7', name: 'Cocina', install: '2027-02-01', designer: '', archivedReason: 'unassigned' });
  });

  it.each([[[]], [undefined], [null]])('priorityAnalysis %s: los guardados siguen activos salvo delivered', (sheet) => {
    const bloc = { projects: { 1: { privateNotes: 'n' }, 2: { delivered: true } } };
    const { active, archived } = build(sheet, bloc);
    expect(keys(active)).toEqual(['1']);
    expect(active[0]).toMatchObject({ so: '1', name: '', archivedReason: '' });
    expect(keys(archived)).toEqual(['2']);
  });

  it('ignora restos parciales y nodos null', () => {
    const bloc = { projects: { 1: null, 2: { name: 'sin datos' }, 3: { milestones: null }, 4: { milestones: { m: null } } } };
    expect(build([row('9')], bloc).archived).toEqual([]);
    expect(build([], { projects: null })).toEqual({ active: [], archived: [] });
    expect(build([], {})).toEqual({ active: [], archived: [] });
  });
});

describe('normalizeMilestones', () => {
  it('ordena por createdAt, tambien las subtareas, y descarta lo que no tiene titulo', () => {
    const out = normalizeMilestones({
      b: ms('segundo', { createdAt: 2, subs: { y: { title: 'dos', createdAt: 2 }, x: { title: 'uno', createdAt: 1, done: true }, z: { done: true } } }),
      a: ms('primero', { createdAt: 1, pos: 2, pinnedAt: 10 }),
      c: { done: true },
      d: ms('   '),
      e: null,
    });
    expect(out).toEqual([
      { id: 'a', title: 'primero', due: '', done: false, createdAt: 1, pos: 2, pinnedAt: 10, subs: [] },
      {
        id: 'b', title: 'segundo', due: '', done: false, createdAt: 2,
        subs: [{ id: 'x', title: 'uno', done: true, createdAt: 1 }, { id: 'y', title: 'dos', done: false, createdAt: 2 }],
      },
    ]);
  });

  it('sin datos da []', () => {
    expect(normalizeMilestones(null)).toEqual([]);
    expect(normalizeMilestones(undefined)).toEqual([]);
  });
});

const project = (key, install, milestones, name = key) => ({
  key, name, install, milestones: normalizeMilestones(milestones),
});
const titles = (rows) => rows.map((r) => r.m.title);

describe('orderMilestones', () => {
  it('fecha del hito o instalacion heredada', () => {
    const rows = orderMilestones(
      [project('a', '2026-12-30', { m: ms('hereda') }), project('b', '', { n: ms('vence', { due: '2026-12-26' }) })],
      [], today,
    );
    expect(titles(rows)).toEqual(['vence', 'hereda']);
    expect(rows[1]).toMatchObject({ eff: '2026-12-30', days: 6, inherited: true });
    expect(rows[0]).toMatchObject({ eff: '2026-12-26', days: 2, inherited: false });
  });

  it('a igual fecha gana el que instala antes y la suelta sin fecha queda ultima', () => {
    const due = { due: '2026-12-28' };
    const rows = orderMilestones(
      [project('tarde', '2027-03-01', { m: ms('tarde', due) }), project('pronto', '2027-01-01', { n: ms('pronto', due) })],
      normalizeMilestones({ s: ms('suelta'), f: ms('suelta con fecha', due) }),
      today,
    );
    expect(titles(rows)).toEqual(['pronto', 'tarde', 'suelta con fecha', 'suelta']);
    expect(rows[3]).toMatchObject({ project: null, eff: '', days: null, inherited: false });
  });

  it('pendientes primero', () => {
    const rows = orderMilestones([], normalizeMilestones({
      a: ms('hecha', { done: true, due: '2026-01-01', pos: 1 }), b: ms('pendiente'),
    }), today);
    expect(titles(rows)).toEqual(['pendiente', 'hecha']);
  });

  const dated = (extra) => normalizeMilestones(Object.fromEntries(
    Object.entries(extra).map(([title, e]) => [title, ms(title, e)]),
  ));

  it('pos: 1 pone primero a un hito tardio', () => {
    const rows = orderMilestones([], dated({ a: { due: '2026-12-25' }, b: { due: '2027-06-01', pos: 1, pinnedAt: 1 } }), today);
    expect(titles(rows)).toEqual(['b', 'a']);
  });

  it('dos con pos: 1: primero el pinnedAt mayor', () => {
    const rows = orderMilestones([], dated({
      a: { due: '2026-12-25' }, viejo: { pos: 1, pinnedAt: 1 }, nuevo: { pos: 1, pinnedAt: 2 },
    }), today);
    expect(titles(rows)).toEqual(['nuevo', 'viejo', 'a']);
  });

  it('pos: 99 queda ultimo sin huecos, el mas reciente al final', () => {
    const rows = orderMilestones([], dated({
      a: { due: '2026-12-25' }, viejo: { pos: 99, pinnedAt: 1 }, nuevo: { pos: 99, pinnedAt: 2 }, z: {},
    }), today);
    expect(titles(rows)).toEqual(['a', 'z', 'viejo', 'nuevo']);
    expect(rows.every(Boolean)).toBe(true);
    expect(rows).toHaveLength(4);
  });
});

describe('filterRows', () => {
  const rows = orderMilestones(
    [project('p1', '', {
      a: ms('Cortar', { due: '2026-12-23' }),
      b: ms('Medir', { due: '2026-12-31' }),
      c: ms('Pintar', { due: '2027-01-01' }),
      d: ms('Hecho', { due: '2026-12-01', done: true }),
    }, 'Casa Gomez')],
    normalizeMilestones({ s: ms('Llamar') }),
    today,
  );
  const f = (opts) => titles(filterRows(rows, { tab: 'pend', ...opts }));

  it('pestanas', () => {
    expect(f({})).toEqual(['Cortar', 'Medir', 'Pintar', 'Llamar']);
    expect(f({ tab: 'week' })).toEqual(['Cortar', 'Medir']);
    expect(f({ tab: 'late' })).toEqual(['Cortar']);
    expect(f({ tab: 'done' })).toEqual(['Hecho']);
  });

  it('por proyecto y sueltas', () => {
    expect(f({ projectKey: 'p1' })).toEqual(['Cortar', 'Medir', 'Pintar']);
    expect(f({ projectKey: 'loose' })).toEqual(['Llamar']);
  });

  it('busqueda sin distinguir mayusculas en titulo y proyecto', () => {
    expect(f({ q: 'MEDIR' })).toEqual(['Medir']);
    expect(f({ q: 'gomez' })).toEqual(['Cortar', 'Medir', 'Pintar']);
    expect(f({ q: '  lla ' })).toEqual(['Llamar']);
  });
});

describe('pinPosition', () => {
  const rows = [{ m: { done: false } }, { m: { done: false } }, { m: { done: true } }];
  it('base 1, acotada a los pendientes', () => {
    expect(pinPosition(rows, 0)).toBe(1);
    expect(pinPosition(rows, 1)).toBe(2);
    expect(pinPosition(rows, -3)).toBe(1);
    expect(pinPosition(rows, 9)).toBe(2);
    expect(pinPosition([], 4)).toBe(1);
  });
});

// Lo que hace la vista al mover: fija la fila soltada y vuelve a ordenar.
describe('mover y reordenar', () => {
  // Aplica los movimientos [fila, destino] y comprueba cada uno.
  const play = (titlesInOrder, moves) => {
    const loose = normalizeMilestones(Object.fromEntries(
      titlesInOrder.map((title, i) => [title, ms(title, { createdAt: i })]),
    ));
    let rows = orderMilestones([], loose, today);
    moves.forEach(([title, toIndex], step) => {
      const moved = loose.find((m) => m.title === title);
      Object.assign(moved, { pos: pinPosition(rows, toIndex), pinnedAt: step + 1 });
      rows = orderMilestones([], loose, today);
      expect(rows[toIndex].m.title, JSON.stringify(moves.slice(0, step + 1))).toBe(title);
    });
    return titles(rows);
  };

  it('A abajo y despues C abajo', () => {
    expect(play(['A', 'B', 'C'], [['A', 2]])).toEqual(['B', 'C', 'A']);
    expect(play(['A', 'B', 'C'], [['A', 2], ['C', 2]])).toEqual(['B', 'A', 'C']);
  });

  it.each([3, 4, 5])('toda secuencia de hasta 3 movimientos con %i filas', (n) => {
    const names = ['A', 'B', 'C', 'D', 'E'].slice(0, n);
    const single = names.flatMap((title) => names.map((_, toIndex) => [title, toIndex]));
    for (const a of single) {
      for (const b of single) {
        for (const c of single) play(names, [a, b, c]);
      }
    }
  });
});

describe('progress', () => {
  it('cuenta hechos y porcentaje', () => {
    expect(progress([])).toEqual({ done: 0, total: 0, pct: 0 });
    expect(progress([{ done: true }, { done: false }, { done: false }])).toEqual({ done: 1, total: 3, pct: 33 });
  });
});
