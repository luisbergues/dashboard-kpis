// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

const bloc = vi.hoisted(() => ({ state: null }));
vi.mock('../useBloc', () => ({ useBloc: () => bloc.state }));

import NotesTab from '../NotesTab';
import BlocView from '../../views/BlocView';
import { LanguageProvider } from '../../utils/LanguageContext';

const notes = {
  a: { title: 'Alfa', body: 'uno', updated: 1 },
  b: { title: 'Beta', body: 'dos', updated: 2 },
};

const spyStore = () => ({
  createNote: vi.fn(() => ({ id: 'n', saved: Promise.resolve() })),
  saveNote: vi.fn().mockResolvedValue(),
  removeNote: vi.fn().mockResolvedValue(),
});

const tab = (value, store) => (
  <LanguageProvider><NotesTab notes={value} store={store} /></LanguageProvider>
);
const mount = (value = notes, store = spyStore()) => {
  const view = render(tab(value, store));
  return { store, ...view, update: (next) => view.rerender(tab(next, store)) };
};

const item = (name) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const open = (name) => fireEvent.click(item(name));
const title = () => screen.getByRole('textbox', { name: /note title/i });
const body = () => screen.getByRole('textbox', { name: /note text/i });
const type = (field, value) => fireEvent.change(field, { target: { value } });
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const listed = () => [...document.querySelectorAll('.bloc-note-item strong')].map((n) => n.textContent);
const deleteNote = () => {
  fireEvent.click(screen.getByRole('button', { name: /delete note/i }));
  fireEvent.click(screen.getByRole('button', { name: /tap again/i }));
};
const hidePage = () => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  fireEvent(document, new Event('visibilitychange'));
  delete document.visibilityState;
};

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('guardado automatico de notas', () => {
  it('guarda una vez 600 ms despues de la ultima tecla', async () => {
    const { store } = mount();
    open('Alfa');
    type(body(), 'un');
    await tick(400);
    type(body(), 'uno mas');
    await tick(599);
    expect(store.saveNote).not.toHaveBeenCalled();
    await tick(1);
    expect(store.saveNote.mock.calls).toEqual([['a', { title: 'Alfa', body: 'uno mas' }]]);
    await tick(2000);
    expect(store.saveNote).toHaveBeenCalledTimes(1);
  });

  it('cambiar de nota antes de los 600 ms guarda la anterior con su id', async () => {
    const { store } = mount();
    open('Alfa');
    type(title(), 'Alfa nueva');
    open('Beta');
    expect(store.saveNote.mock.calls).toEqual([['a', { title: 'Alfa nueva', body: 'uno' }]]);
    type(body(), 'dos mas');
    await tick(600);
    expect(store.saveNote.mock.calls[1]).toEqual(['b', { title: 'Beta', body: 'dos mas' }]);
    expect(store.saveNote).toHaveBeenCalledTimes(2);
  });

  it('desmontar guarda lo pendiente', () => {
    const { store, unmount } = mount();
    open('Alfa');
    type(body(), 'casi');
    unmount();
    expect(store.saveNote.mock.calls).toEqual([['a', { title: 'Alfa', body: 'casi' }]]);
  });

  it.each([
    ['pagehide', () => fireEvent(window, new Event('pagehide'))],
    ['la pestaña oculta', hidePage],
  ])('%s guarda lo pendiente sin esperar', async (_, leave) => {
    const { store } = mount();
    open('Alfa');
    type(body(), 'me voy');
    leave();
    expect(store.saveNote.mock.calls).toEqual([['a', { title: 'Alfa', body: 'me voy' }]]);
    await tick(600);
    expect(store.saveNote).toHaveBeenCalledTimes(1);
  });

  it('abrir o dejar el texto como estaba no escribe', async () => {
    const { store, unmount } = mount();
    open('Alfa');
    open('Beta');
    type(body(), 'x');
    type(body(), 'dos');
    await tick(600);
    unmount();
    expect(store.saveNote).not.toHaveBeenCalled();
  });

  it('volver al texto anterior mientras el primer guardado no confirmo si escribe', async () => {
    const store = spyStore();
    store.saveNote.mockReturnValue(new Promise(() => {}));
    mount(notes, store);
    open('Alfa');
    type(body(), 'otro');
    await tick(600);
    type(body(), 'uno');
    await tick(600);
    expect(store.saveNote.mock.calls[1]).toEqual(['a', { title: 'Alfa', body: 'uno' }]);
  });

  it('un snapshot nuevo no pisa el texto en edicion', async () => {
    const { update } = mount();
    open('Alfa');
    type(body(), 'escribiendo');
    update({ ...notes, a: { title: 'Remota', body: 'remoto', updated: 9 } });
    expect(body().value).toBe('escribiendo');
    expect(title().value).toBe('Alfa');
  });

  it('confirmado el guardado, los cambios remotos se ven', async () => {
    const { update } = mount();
    open('Alfa');
    type(body(), 'mio');
    await tick(600);
    update({ ...notes, a: { title: 'Alfa', body: 'mio', updated: 9 } });
    update({ ...notes, a: { title: 'Alfa', body: 'de otra pestaña', updated: 10 } });
    expect(body().value).toBe('de otra pestaña');
  });

  it('si guardar falla queda el borrador y la proxima tecla reintenta', async () => {
    const store = spyStore();
    store.saveNote.mockResolvedValueOnce(false);
    const { update } = mount(notes, store);
    open('Alfa');
    type(body(), 'importante');
    await tick(600);
    // El eco local de RTDB y su vuelta atras no se llevan el borrador.
    update({ ...notes, a: { ...notes.a, body: 'importante' } });
    update(notes);
    expect(body().value).toBe('importante');
    type(body(), 'importante!');
    await tick(600);
    expect(store.saveNote.mock.calls[1]).toEqual(['a', { title: 'Alfa', body: 'importante!' }]);
  });

  it('borrar una nota cancela su guardado pendiente', async () => {
    const { store, unmount } = mount();
    open('Alfa');
    type(body(), 'no volver');
    deleteNote();
    await tick(2000);
    unmount();
    expect(store.removeNote.mock.calls).toEqual([['a']]);
    expect(store.saveNote).not.toHaveBeenCalled();
  });
});

describe('lista de notas', () => {
  it('la ultima modificada va primero', () => {
    mount();
    expect(listed()).toEqual(['Beta', 'Alfa']);
  });

  it('una nota vacia se lista con un nombre de relleno', () => {
    mount({ v: { title: '', body: '', updated: 1 } });
    expect(listed()).toEqual(['Untitled']);
  });

  it('reordenarse al guardar no cambia la nota abierta ni el foco', () => {
    const { update } = mount();
    open('Alfa');
    body().focus();
    const field = body();
    update({ ...notes, a: { ...notes.a, updated: 5 } });
    expect(listed()).toEqual(['Alfa', 'Beta']);
    expect(body()).toBe(field);
    expect(document.activeElement).toBe(field);
    expect(item('Alfa').getAttribute('aria-current')).toBe('true');
  });

  it('nota nueva: se selecciona sin esperar al servidor y enfoca el titulo', () => {
    const store = spyStore();
    store.createNote.mockReturnValue({ id: 'n', saved: new Promise(() => {}) });
    const { update } = mount(notes, store);
    fireEvent.click(screen.getByRole('button', { name: /new note/i }));
    // El eco local de RTDB.
    update({ ...notes, n: { title: '', body: '', updated: 3 } });
    expect(title().value).toBe('');
    expect(document.activeElement).toBe(title());
  });
});

describe('Notas dentro de Mi Bloc', () => {
  const setBloc = (saved, store = spyStore()) => {
    bloc.state = { bloc: { projects: {}, loose: {}, notes: saved }, ready: true, error: null, store };
    return store;
  };
  const tree = () => (
    <LanguageProvider>
      <BlocView data={{ priorityAnalysis: [] }} currentUser={{ uid: 'u1' }} userProfile={{ designerName: 'Ana' }} />
    </LanguageProvider>
  );
  const goTo = (name) => fireEvent.click(screen.getByRole('tab', { name }));

  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { console.error.mockRestore(); });

  it('Notas va entre Proyectos y Archivados, con su cantidad', () => {
    setBloc(notes);
    render(tree());
    expect(screen.getAllByRole('tab').slice(0, 4).map((t) => t.textContent))
      .toEqual(['Priorities0', 'Projects0', 'Notes2', 'Archived0']);
  });

  it('cambiar de pestaña guarda lo pendiente', () => {
    const store = setBloc(notes);
    render(tree());
    goTo(/notes/i);
    open('Alfa');
    type(body(), 'antes de irme');
    goTo(/projects/i);
    expect(store.saveNote.mock.calls).toEqual([['a', { title: 'Alfa', body: 'antes de irme' }]]);
  });

  it('un guardado fallido avisa y el borrador sobrevive al cambio de pestaña', async () => {
    const store = setBloc(notes);
    store.saveNote.mockRejectedValue(new Error('no'));
    render(tree());
    goTo(/notes/i);
    open('Alfa');
    type(body(), 'no perder');
    await tick(600);
    expect(screen.getByRole('alert').textContent).toMatch(/could not save/i);
    goTo(/projects/i);
    goTo(/notes/i);
    expect(body().value).toBe('no perder');
  });

  it('si crear falla se ve el aviso', async () => {
    const store = setBloc(notes);
    store.createNote.mockReturnValue({ id: 'n', saved: Promise.reject(new Error('no')) });
    render(tree());
    goTo(/notes/i);
    fireEvent.click(screen.getByRole('button', { name: /new note/i }));
    await tick(0);
    expect(screen.getByRole('alert').textContent).toMatch(/could not save/i);
  });

  it('una nota borrada en otra pestaña no resucita con el guardado tardio', async () => {
    const store = setBloc(notes);
    const { rerender } = render(tree());
    goTo(/notes/i);
    open('Alfa');
    type(body(), 'tarde');
    bloc.state = { ...bloc.state, bloc: { ...bloc.state.bloc, notes: { b: notes.b } } };
    rerender(tree());
    await tick(600);
    goTo(/projects/i);
    expect(store.saveNote).not.toHaveBeenCalled();
  });
});

describe('apuntes privados', () => {
  const project = { so: '100', name: 'Casa Perez', eng: 'Ana', install: '2099-03-01', status: 'ENGINEERING' };
  const state = (store, privateNotes) => {
    bloc.state = {
      bloc: { projects: privateNotes ? { 100: { so: '100', privateNotes } } : {}, loose: {}, notes: {} },
      ready: true, error: null, store,
    };
  };
  const tree = () => (
    <LanguageProvider>
      <BlocView data={{ priorityAnalysis: [project] }} currentUser={{ uid: 'u1' }} userProfile={{ designerName: 'Ana' }} />
    </LanguageProvider>
  );
  const box = () => screen.getByRole('textbox', { name: /private notes/i });
  const openCasa = () => {
    fireEvent.click(screen.getByRole('tab', { name: /projects/i }));
    fireEvent.click(screen.getByRole('button', { name: /Casa Perez/ }));
  };

  it('se guardan solos a los 600 ms, sin salir del campo, y despues se ven los cambios remotos', async () => {
    const store = { savePrivateNotes: vi.fn().mockResolvedValue() };
    state(store);
    const { rerender } = render(tree());
    openCasa();
    type(box(), 'llamar');
    await tick(600);
    fireEvent.blur(box());
    expect(store.savePrivateNotes.mock.calls).toEqual([[expect.objectContaining({ key: '100' }), 'llamar']]);
    state(store, 'llamar');
    rerender(tree());
    await tick(0);
    state(store, 'de otra pestaña');
    rerender(tree());
    expect(box().value).toBe('de otra pestaña');
  });
});
