import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createSaveGuard } from '../saveGuard';

const project = { key: '100' };
const setup = () => {
  let failure = null;
  const guard = createSaveGuard((next) => { failure = typeof next === 'function' ? next(failure) : next; });
  const bloc = { notes: { a: {}, b: {} }, loose: { m: {} }, projects: {} };
  guard.seen(bloc);
  const actions = {
    saveNote: vi.fn().mockResolvedValue(),
    savePrivateNotes: vi.fn().mockResolvedValue(),
    removeNote: vi.fn().mockResolvedValue(),
    patchMilestone: vi.fn().mockResolvedValue(),
  };
  return { guard, bloc, actions, store: guard.wrap(actions), shown: () => failure !== null, dismiss: () => { failure = null; } };
};
const no = () => Promise.reject(new Error('no'));

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { console.error.mockRestore(); });

describe('aviso con un borrador sin guardar', () => {
  it.each([
    ['nota', 'saveNote', ['a', {}], ['b', {}]],
    ['apuntes', 'savePrivateNotes', [project, 'x'], [{ key: '200' }, 'y']],
  ])('%s: otro guardado no lo quita; el mismo si', async (_, name, args, other) => {
    const { actions, store, shown } = setup();
    actions[name].mockImplementationOnce(no);
    await store[name](...args);
    await store[name](...other);
    await store.patchMilestone(null, 'm', { done: true });
    expect(shown()).toBe(true);
    await store[name](...args);
    expect(shown()).toBe(false);
  });

  it('con dos borradores fallidos hacen falta los dos', async () => {
    const { actions, store, shown } = setup();
    actions.saveNote.mockImplementationOnce(no).mockImplementationOnce(no);
    await store.saveNote('a', {});
    await store.saveNote('b', {});
    await store.saveNote('b', {});
    expect(shown()).toBe(true);
    await store.saveNote('a', {});
    expect(shown()).toBe(false);
  });

  it('borrar la nota lo quita', async () => {
    const { actions, store, shown } = setup();
    actions.saveNote.mockImplementationOnce(no);
    await store.saveNote('a', {});
    await store.removeNote('a');
    expect(shown()).toBe(false);
  });

  it('si borrar falla sigue, aunque el eco local haya sacado la nota', async () => {
    const { guard, bloc, actions, store, shown } = setup();
    actions.saveNote.mockImplementationOnce(no);
    await store.saveNote('a', {});
    let reject;
    actions.removeNote.mockReturnValue(new Promise((_, r) => { reject = r; }));
    const removing = store.removeNote('a');
    guard.seen({ ...bloc, notes: { b: {} } });
    guard.seen(bloc);
    reject(new Error('no'));
    await removing;
    await store.patchMilestone(null, 'm', { done: true });
    expect(shown()).toBe(true);
  });

  it('borrada en otro equipo, se quita', async () => {
    const { guard, bloc, actions, store, shown } = setup();
    actions.saveNote.mockImplementationOnce(no);
    await store.saveNote('a', {});
    guard.seen({ ...bloc, notes: { b: {} } });
    expect(shown()).toBe(false);
  });

  it('cerrado el aviso, lo viejo no deja fijo al siguiente', async () => {
    const { actions, store, shown, dismiss } = setup();
    actions.saveNote.mockImplementationOnce(no);
    await store.saveNote('a', {});
    dismiss();
    actions.patchMilestone.mockImplementationOnce(no);
    await store.patchMilestone(null, 'm', { done: true });
    await store.patchMilestone(null, 'm', { done: true });
    expect(shown()).toBe(false);
  });

  it('un fallo que llega despues de un guardado mas nuevo no queda fijo', async () => {
    const { actions, store, shown } = setup();
    let reject;
    actions.saveNote.mockReturnValueOnce(new Promise((_, r) => { reject = r; }));
    const old = store.saveNote('a', {});
    await store.saveNote('a', {});
    reject(new Error('no'));
    await old;
    await store.patchMilestone(null, 'm', { done: true });
    expect(shown()).toBe(false);
  });
});
