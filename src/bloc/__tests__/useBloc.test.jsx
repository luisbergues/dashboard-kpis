// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';

const fb = vi.hoisted(() => ({ db: {}, subs: [] }));
vi.mock('../../utils/firebase', () => ({
  get db() { return fb.db; },
  ref: (_db, path) => ({ path }),
  update: vi.fn(),
  onValue: (reference, next, fail) => {
    const sub = { path: reference.path, next, fail, off: vi.fn() };
    fb.subs.push(sub);
    return sub.off;
  },
}));

import { useBloc } from '../useBloc';

const emit = (sub, value) => act(() => sub.next({ val: () => value }));
const empty = { projects: {}, loose: {}, notes: {} };
const data = { loose: { a: { title: 'mia' } } };

// Guarda lo que devolvio CADA render, no solo el ultimo.
const setup = (uid) => {
  const renders = [];
  const view = renderHook(({ id }) => {
    const out = useBloc(id);
    renders.push({ id, ...out });
    return out;
  }, { initialProps: { id: uid } });
  return { ...view, renders };
};

beforeEach(() => { fb.db = {}; fb.subs = []; });
afterEach(cleanup);

describe('useBloc', () => {
  it('un solo listener sobre bloc/{uid} y las tres secciones siempre presentes', () => {
    const { result, rerender } = setup('u1');
    expect(result.current.ready).toBe(false);
    expect(result.current.bloc).toEqual(empty);
    emit(fb.subs[0], data);
    rerender({ id: 'u1' });
    expect(fb.subs.map((s) => s.path)).toEqual(['bloc/u1']);
    expect(result.current).toMatchObject({ ready: true, error: null, bloc: { ...empty, ...data } });
  });

  it('un bloc vacio queda listo', () => {
    const { result } = setup('u1');
    emit(fb.subs[0], null);
    expect(result.current.ready).toBe(true);
    expect(result.current.bloc).toEqual(empty);
  });

  it('el store es el mismo mientras no cambie el uid', () => {
    const { result, rerender } = setup('u1');
    const first = result.current.store;
    emit(fb.subs[0], data);
    rerender({ id: 'u1' });
    expect(result.current.store).toBe(first);
    rerender({ id: 'u2' });
    expect(result.current.store).not.toBe(first);
  });

  it('cambiar de uid vacia los datos en el primer render y se desuscribe', () => {
    const { rerender, renders } = setup('u1');
    emit(fb.subs[0], data);
    rerender({ id: 'u2' });
    for (const r of renders.filter((x) => x.id === 'u2')) {
      expect(r.bloc).toEqual(empty);
      expect(r.ready).toBe(false);
    }
    expect(fb.subs[0].off).toHaveBeenCalled();
    expect(fb.subs[1].path).toBe('bloc/u2');
  });

  it('volver a entrar con el mismo uid espera el snapshot nuevo', () => {
    const { result, rerender } = setup('u1');
    emit(fb.subs[0], data);
    rerender({ id: null });
    expect(result.current.bloc).toEqual(empty);
    rerender({ id: 'u1' });
    expect(result.current.ready).toBe(false);
    expect(result.current.bloc).toEqual(empty);
  });

  it('sin uid no suscribe', () => {
    const { result } = setup(undefined);
    expect(fb.subs).toHaveLength(0);
    expect(result.current).toMatchObject({ ready: false, error: null, store: null, bloc: empty });
  });

  it('permiso denegado deja error y ready: true', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = setup('u1');
    const denied = new Error('PERMISSION_DENIED');
    act(() => fb.subs[0].fail(denied));
    expect(result.current).toMatchObject({ ready: true, error: denied, bloc: empty });
    vi.restoreAllMocks();
  });

  it('sin base configurada queda listo, con error y sin suscribirse', () => {
    fb.db = null;
    const { result } = setup('u1');
    expect(result.current.ready).toBe(true);
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.bloc).toEqual(empty);
    expect(fb.subs).toHaveLength(0);
  });
});
