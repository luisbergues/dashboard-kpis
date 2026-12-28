import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const update = vi.hoisted(() => vi.fn());
vi.mock('../../utils/firebase', () => ({
  db: {},
  ref: (_db, path) => ({ path }),
  update,
  onValue: vi.fn(),
}));

import { createBlocStore } from '../blocStore';
import { createDemoDb } from '../../utils/demoDb';

const NOW = new Date('2026-12-24T12:00:00Z').getTime();
const project = { key: '123', so: '123', name: 'Casa Perez', install: '2027-01-10' };
const info = { 'projects/123/so': '123', 'projects/123/name': 'Casa Perez', 'projects/123/install': '2027-01-10' };

// El unico update() que hizo la llamada.
const written = () => {
  expect(update).toHaveBeenCalledTimes(1);
  expect(update.mock.calls[0][0].path).toBe('bloc/u1');
  return update.mock.calls[0][1];
};

let store;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  update.mockReset();
  update.mockResolvedValue();
  store = createBlocStore('u1');
});
afterEach(() => vi.useRealTimers());

describe('createBlocStore', () => {
  it('toda escritura cae dentro de bloc/{uid}', async () => {
    const rows = [{ m: { id: 'm1', pos: 1 }, project }];
    const calls = [
      () => store.addMilestones(project, [{ title: 'a', due: '' }]),
      () => store.patchMilestone(project, 'm1', { title: 'b' }),
      () => store.removeMilestone(project, 'm1'),
      () => store.addSub(project, 'm1', 's'),
      () => store.patchSub(project, 'm1', 's1', { done: true }),
      () => store.removeSub(project, 'm1', 's1'),
      () => store.unpinAll(rows),
      () => store.setDelivered(project, true),
      () => store.savePrivateNotes(project, 'x'),
      () => store.createNote().saved,
      () => store.saveNote('n1', { title: 't', body: 'b' }),
      () => store.removeNote('n1'),
    ];
    for (const call of calls) await call();
    expect(update).toHaveBeenCalledTimes(calls.length);
    for (const [reference, patch] of update.mock.calls) {
      expect(reference.path).toBe('bloc/u1');
      for (const key of Object.keys(patch)) expect(key).toMatch(/^(projects|loose|notes)\//);
    }
  });

  it('agregar un hito guarda so, name e install del proyecto en el mismo update', async () => {
    await store.addMilestones(project, [{ title: '  Medir  ', due: '2027-01-05' }]);
    const patch = written();
    expect(patch).toMatchObject(info);
    const [key] = Object.keys(patch).filter((k) => k.includes('/milestones/'));
    expect(key).toMatch(/^projects\/123\/milestones\/[^/]+$/);
    expect(patch[key]).toEqual({ title: 'Medir', due: '2027-01-05', done: false, createdAt: NOW });
  });

  it('un lote conserva su orden, saltea titulos vacios y no inventa fecha', async () => {
    await store.addMilestones(null, [{ title: 'uno' }, { title: '   ' }, { title: 'dos', due: undefined }]);
    const patch = written();
    expect(Object.keys(patch).every((k) => /^loose\/[^/]+$/.test(k))).toBe(true);
    const items = Object.values(patch).sort((a, b) => a.createdAt - b.createdAt);
    expect(items).toEqual([
      { title: 'uno', due: '', done: false, createdAt: NOW },
      { title: 'dos', due: '', done: false, createdAt: NOW + 1 },
    ]);
  });

  it('devuelve los ids de lo agregado, en orden', async () => {
    const ids = await store.addMilestones(null, [{ title: 'uno' }, { title: ' ' }, { title: 'dos' }]);
    expect(ids).toHaveLength(2);
    expect(ids.map((id) => written()[`loose/${id}`].title)).toEqual(['uno', 'dos']);
    expect(await store.addMilestones(null, [])).toEqual([]);
  });

  it('sin nada que agregar no escribe', async () => {
    await store.addMilestones(project, [{ title: ' ' }]);
    await store.addMilestones(project, []);
    await store.addSub(project, 'm1', '  ');
    await store.patchMilestone(project, 'm1', {});
    await store.patchSub(project, 'm1', 's1', { title: undefined });
    await store.saveNote('n1', {});
    expect(update).not.toHaveBeenCalled();
  });

  it('patchMilestone escribe solo los campos cambiados', async () => {
    await store.patchMilestone(project, 'm1', { done: false, due: undefined });
    expect(written()).toEqual({ 'projects/123/milestones/m1/done': false });
  });

  it('marcar hecho limpia pos y pinnedAt', async () => {
    await store.patchMilestone(null, 'm1', { done: true });
    expect(written()).toEqual({ 'loose/m1/done': true, 'loose/m1/pos': null, 'loose/m1/pinnedAt': null });
  });

  it('fijar una posicion anota cuando se movio', async () => {
    await store.patchMilestone(project, 'm1', { pos: 2 });
    expect(written()).toEqual({
      'projects/123/milestones/m1/pos': 2,
      'projects/123/milestones/m1/pinnedAt': NOW,
    });
  });

  it('soltar la posicion borra tambien pinnedAt', async () => {
    await store.patchMilestone(null, 'm1', { pos: null });
    expect(written()).toEqual({ 'loose/m1/pos': null, 'loose/m1/pinnedAt': null });
  });

  it('subtareas: agrega, cambia y borra bajo su hito', async () => {
    await store.addSub(null, 'm1', ' cortar ');
    const [key] = Object.keys(written());
    expect(key).toMatch(/^loose\/m1\/subs\/[^/]+$/);
    expect(written()[key]).toEqual({ title: 'cortar', done: false, createdAt: NOW });

    update.mockClear();
    await store.patchSub(project, 'm1', 's1', { done: true });
    expect(written()).toEqual({ 'projects/123/milestones/m1/subs/s1/done': true });

    update.mockClear();
    await store.removeSub(project, 'm1', 's1');
    expect(written()).toEqual({ 'projects/123/milestones/m1/subs/s1': null });

    update.mockClear();
    await store.removeMilestone(null, 'm1');
    expect(written()).toEqual({ 'loose/m1': null });
  });

  it('unpinAll suelta todos los fijados en un solo update', async () => {
    await store.unpinAll([
      { m: { id: 'a', pos: 1 }, project },
      { m: { id: 'b' }, project },
      { m: { id: 'c', pos: 3 }, project: null },
    ]);
    expect(written()).toEqual({
      'projects/123/milestones/a/pos': null,
      'projects/123/milestones/a/pinnedAt': null,
      'loose/c/pos': null,
      'loose/c/pinnedAt': null,
    });
  });

  it('unpinAll sin fijados no escribe', async () => {
    await store.unpinAll([{ m: { id: 'b' }, project: null }]);
    expect(update).not.toHaveBeenCalled();
  });

  it('setDelivered guarda el proyecto y la fecha, y al deshacer la borra', async () => {
    await store.setDelivered(project, true);
    expect(written()).toEqual({ ...info, 'projects/123/delivered': true, 'projects/123/deliveredAt': NOW });
    update.mockClear();
    await store.setDelivered(project, false);
    expect(written()).toEqual({ ...info, 'projects/123/delivered': false, 'projects/123/deliveredAt': null });
  });

  it('savePrivateNotes guarda el proyecto junto al texto', async () => {
    await store.savePrivateNotes(project, 'llamar antes');
    expect(written()).toEqual({ ...info, 'projects/123/privateNotes': 'llamar antes' });
  });

  it('sin proyecto no escribe nada bajo projects/', async () => {
    await store.setDelivered(null, true);
    await store.savePrivateNotes(null, 'x');
    expect(update).not.toHaveBeenCalled();
  });

  it('notas: crear devuelve el id sin esperar al servidor, guardar y borrar', async () => {
    update.mockReturnValueOnce(new Promise(() => {}));
    const { id, saved } = store.createNote();
    expect(saved).toBeInstanceOf(Promise);
    expect(written()).toEqual({ [`notes/${id}`]: { title: '', body: '', createdAt: NOW, updated: NOW } });

    update.mockClear();
    await store.saveNote(id, { title: 'T', body: 'B' });
    expect(written()).toEqual({ [`notes/${id}/title`]: 'T', [`notes/${id}/body`]: 'B', [`notes/${id}/updated`]: NOW });

    update.mockClear();
    await store.removeNote(id);
    expect(written()).toEqual({ [`notes/${id}`]: null });
  });

  it('un error de escritura se propaga', async () => {
    update.mockRejectedValue(new Error('PERMISSION_DENIED'));
    await expect(store.patchMilestone(null, 'm1', { done: true })).rejects.toThrow('PERMISSION_DENIED');
    await expect(store.createNote().saved).rejects.toThrow('PERMISSION_DENIED');
  });

  it('las rutas multiples funcionan en el backend del modo demo', async () => {
    const demo = createDemoDb();
    update.mockImplementation(demo.update);
    await store.addMilestones(project, [{ title: 'Medir', due: '' }]);
    const saved = () => demo._dump().bloc.u1.projects['123'];
    const [mId] = Object.keys(saved().milestones);
    await store.patchMilestone(project, mId, { pos: 1 });
    await store.patchMilestone(project, mId, { done: true });
    expect(saved().name).toBe('Casa Perez');
    expect(saved().milestones[mId]).toEqual({ title: 'Medir', due: '', done: true, createdAt: NOW });
  });
});

describe('separacion de notas', () => {
  it('nada en src/bloc nombra las notas de proyecto ni del calendario', () => {
    const dir = 'src/bloc';
    const sources = readdirSync(dir, { recursive: true })
      .filter((f) => /\.(js|jsx)$/.test(f) && !f.includes('__tests__'));
    expect(sources.length).toBeGreaterThan(0);
    for (const file of sources) {
      expect(readFileSync(join(dir, file), 'utf8'), file)
        .not.toMatch(/project_notes|calendar_notes|notesHelper|projectNotes|noteTags/);
    }
  });
});

describe('titulos en los cambios', () => {
  it('patchMilestone y patchSub recortan el titulo', async () => {
    await store.patchMilestone(null, 'm1', { title: '  Medir  ' });
    expect(written()).toEqual({ 'loose/m1/title': 'Medir' });
    update.mockClear();
    await store.patchSub(null, 'm1', 's1', { title: ' Cortar ' });
    expect(written()).toEqual({ 'loose/m1/subs/s1/title': 'Cortar' });
  });

  it('un titulo en blanco no se escribe: el hito dejaria de verse', async () => {
    await store.patchMilestone(null, 'm1', { title: '   ' });
    await store.patchSub(null, 'm1', 's1', { title: '' });
    await store.patchMilestone(null, 'm1', { title: null });
    expect(update).not.toHaveBeenCalled();
  });

  it('con titulo en blanco igual escribe el resto del cambio', async () => {
    await store.patchSub(null, 'm1', 's1', { title: ' ', done: true });
    expect(written()).toEqual({ 'loose/m1/subs/s1/done': true });
  });
});
