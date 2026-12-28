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

// En pantalla angosta el CSS muestra la lista o el editor segun esta clase; en
// jsdom no hay CSS, asi que se prueba el estado y el foco.
describe('lista o editor', () => {
  const editing = () => document.querySelector('.bloc-note-layout').classList.contains('editing');
  const back = () => screen.getByRole('button', { name: /back to the notes/i });

  it('elegir una nota abre el editor y lleva el foco a Volver', () => {
    mount();
    expect(editing()).toBe(false);
    open('Alfa');
    expect(editing()).toBe(true);
    expect(document.activeElement).toBe(back());
  });

  it('volver guarda lo pendiente y deja el foco en esa nota', () => {
    const { store } = mount();
    open('Alfa');
    type(body(), 'casi');
    fireEvent.click(back());
    expect(store.saveNote.mock.calls).toEqual([['a', { title: 'Alfa', body: 'casi' }]]);
    expect(editing()).toBe(false);
    expect(document.activeElement).toBe(item('Alfa'));
  });

  it('borrar vuelve a la lista con el foco en Nueva nota', () => {
    mount();
    open('Alfa');
    deleteNote();
    expect(editing()).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /new note/i }));
  });

  it('una nota nueva abre en el editor', () => {
    const { update } = mount();
    fireEvent.click(screen.getByRole('button', { name: /new note/i }));
    update({ ...notes, n: { title: '', body: '', updated: 3 } });
    expect(editing()).toBe(true);
    expect(document.activeElement).toBe(title());
  });

  it('si la nota abierta se borra en otro equipo vuelve la lista', () => {
    const { update } = mount();
    open('Alfa');
    update({ b: notes.b });
    expect(editing()).toBe(false);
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

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

describe('volver al texto guardado', () => {
  it('nota: suelta el borrador y despues manda lo remoto', async () => {
    const { store, update } = mount();
    open('Alfa');
    type(body(), 'unox');
    type(body(), 'uno');
    await tick(600);
    update({ ...notes, a: { ...notes.a, body: 'remote' } });
    expect(body().value).toBe('remote');
    expect(store.saveNote).not.toHaveBeenCalled();
  });
});

describe('borrado rechazado o confirmado', () => {
  it('si borrar falla, lo ultimo escrito sigue ahi', async () => {
    const store = spyStore();
    const gone = deferred();
    store.removeNote.mockReturnValue(gone.promise);
    const { update } = mount(notes, store);
    open('Alfa');
    type(body(), 'sin guardar');
    deleteNote();
    update({ b: notes.b });
    await act(async () => { gone.resolve(false); });
    update(notes);
    open('Alfa');
    expect(body().value).toBe('sin guardar');
    expect(store.saveNote).not.toHaveBeenCalled();
  });

  it('borrada con exito no queda borrador ni se guarda al desmontar', async () => {
    const { store, update, unmount } = mount();
    open('Alfa');
    type(body(), 'descartado');
    deleteNote();
    await tick(0);
    update(notes);
    open('Alfa');
    expect(body().value).toBe('uno');
    unmount();
    expect(store.saveNote).not.toHaveBeenCalled();
  });
});

describe('crear rechazado', () => {
  const tree = () => (
    <LanguageProvider>
      <BlocView data={{ priorityAnalysis: [] }} currentUser={{ uid: 'u1' }} userProfile={{ designerName: 'Ana' }} />
    </LanguageProvider>
  );
  const setNotes = (value, store) => {
    bloc.state = { bloc: { projects: {}, loose: {}, notes: value }, ready: true, error: null, store };
  };

  it.each([
    ['en la pestaña Notas', () => {}],
    ['ya en otra pestaña', () => fireEvent.click(screen.getByRole('tab', { name: /projects/i }))],
  ])('%s, el aviso muestra lo que se habia escrito', async (_, leave) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = spyStore();
    const created = deferred();
    store.createNote.mockReturnValue({ id: 'n', saved: created.promise });
    // El servidor atiende en orden: nada de la nota se confirma antes que ella.
    store.saveNote.mockReturnValue(new Promise(() => {}));
    setNotes(notes, store);
    const { rerender } = render(tree());
    fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
    fireEvent.click(screen.getByRole('button', { name: /new note/i }));
    setNotes({ ...notes, n: { title: '', body: '', updated: 3 } }, store);
    rerender(tree());
    type(title(), 'Idea');
    type(body(), 'no la pierdas');
    leave();
    setNotes(notes, store);
    rerender(tree());
    await act(async () => { created.reject(new Error('no')); });
    const alert = screen.getByRole('alert').textContent;
    expect(alert).toContain('Idea');
    expect(alert).toContain('no la pierdas');
    console.error.mockRestore();
  });
});

describe('apuntes privados entre proyectos', () => {
  const sheet = {
    priorityAnalysis: [
      { so: '100', name: 'Casa Perez', eng: 'Ana', install: '2099-03-01', status: 'ENGINEERING' },
      { so: '200', name: 'Casa Gomez', eng: 'Ana', install: '2099-04-01', status: 'ENGINEERING' },
    ],
  };
  const setNotes = (store, saved = {}) => {
    const projects = Object.fromEntries(Object.entries(saved).map(([so, privateNotes]) => [so, { so, privateNotes }]));
    bloc.state = { bloc: { projects, loose: {}, notes: {} }, ready: true, error: null, store };
  };
  const tree = () => (
    <LanguageProvider>
      <BlocView data={sheet} currentUser={{ uid: 'u1' }} userProfile={{ designerName: 'Ana' }} />
    </LanguageProvider>
  );
  const box = () => screen.getByRole('textbox', { name: /private notes/i });
  const goProjects = () => fireEvent.click(screen.getByRole('tab', { name: /projects/i }));
  const openCasa = (name) => fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
  const back = () => fireEvent.click(screen.getByRole('button', { name: /^back$/i }));
  const mountWith = (store, saved) => {
    setNotes(store, saved);
    const view = render(tree());
    goProjects();
    return { ...view, update: (next) => { setNotes(store, next); view.rerender(tree()); } };
  };

  it('lo pendiente de un proyecto se guarda en ese y el otro queda igual', async () => {
    const store = { savePrivateNotes: vi.fn().mockResolvedValue() };
    mountWith(store, { 200: 'de Gomez' });
    openCasa('Casa Perez');
    type(box(), 'de Perez');
    back();
    openCasa('Casa Gomez');
    expect(box().value).toBe('de Gomez');
    await tick(600);
    expect(store.savePrivateNotes.mock.calls).toEqual([[expect.objectContaining({ key: '100' }), 'de Perez']]);
  });

  it('un guardado que falla al salir del proyecto no pierde el texto', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = { savePrivateNotes: vi.fn().mockRejectedValue(new Error('no')) };
    mountWith(store);
    openCasa('Casa Perez');
    type(box(), 'no perder');
    back();
    await tick(0);
    expect(screen.getByRole('alert')).toBeTruthy();
    openCasa('Casa Perez');
    expect(box().value).toBe('no perder');
    // Tambien despues de pasar por otra pestaña.
    fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
    goProjects();
    openCasa('Casa Perez');
    expect(box().value).toBe('no perder');
    console.error.mockRestore();
  });

  it('volver al texto guardado suelta el borrador', async () => {
    const store = { savePrivateNotes: vi.fn().mockResolvedValue() };
    const { update } = mountWith(store, { 100: 'uno' });
    openCasa('Casa Perez');
    type(box(), 'unox');
    type(box(), 'uno');
    await tick(600);
    update({ 100: 'remote' });
    expect(box().value).toBe('remote');
    expect(store.savePrivateNotes).not.toHaveBeenCalled();
  });

  it('confirmado estando fuera del proyecto, no tapa un cambio remoto', async () => {
    const saving = deferred();
    const store = { savePrivateNotes: vi.fn().mockReturnValue(saving.promise) };
    const { update } = mountWith(store);
    openCasa('Casa Perez');
    type(box(), 'mio');
    back();
    update({ 100: 'mio' });
    await act(async () => { saving.resolve(); });
    update({ 100: 'de otro equipo' });
    openCasa('Casa Perez');
    expect(box().value).toBe('de otro equipo');
  });
});

// ---------- IA ----------
const reply = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const stubAi = (...responses) => {
  const fetchMock = vi.fn();
  responses.forEach((r) => fetchMock.mockReturnValueOnce(r instanceof Promise ? r : Promise.resolve(r)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const sentBody = (fetchMock, i = 0) => JSON.parse(fetchMock.mock.calls[i][1].body);
const processNote = () => fireEvent.click(screen.getByRole('button', { name: /turn into actions/i }));
const aiNotes = { summary: 'Resumen', actions: [{ kind: 'milestone', projectKey: '100', title: 'Llamar', due: '2099-01-05' }] };
const casas = [
  { so: '100', name: 'Casa Perez', eng: 'Ana', install: '2099-03-01', status: 'ENGINEERING' },
  { so: '200', name: 'Casa Gomez', eng: 'Ana', install: '2099-04-01', status: 'ENGINEERING' },
];
const aiStore = () => ({ ...spyStore(), addMilestones: vi.fn().mockResolvedValue(), savePrivateNotes: vi.fn().mockResolvedValue() });
const mountAi = async (store = aiStore(), saved = notes) => {
  bloc.state = { bloc: { projects: {}, loose: {}, notes: saved }, ready: true, error: null, store };
  const tree = () => (
    <LanguageProvider>
      <BlocView data={{ priorityAnalysis: casas }} currentUser={{ uid: 'u1' }} userProfile={{ designerName: 'Ana' }} />
    </LanguageProvider>
  );
  const view = render(tree());
  fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
  open('Alfa');
  // Un proyecto entregado desde otra pestaña deja de estar activo.
  const archive = (so) => {
    bloc.state = { ...bloc.state, bloc: { ...bloc.state.bloc, projects: { [so]: { so, delivered: true } } } };
    view.rerender(tree());
  };
  return { store, archive, ...view, update: (next) => { bloc.state = { ...bloc.state, bloc: { ...bloc.state.bloc, notes: next } }; view.rerender(tree()); } };
};
const addButton = () => screen.getByRole('button', { name: /^(add milestone|adding|done)/i });
const target = () => screen.getByRole('combobox', { name: /project/i });

describe('el aviso nombra lo que no se guardo', () => {
  const failing = () => {
    const store = { ...spyStore(), savePrivateNotes: vi.fn().mockRejectedValue(new Error('no')) };
    store.saveNote.mockRejectedValue(new Error('no'));
    return store;
  };
  const alert = () => screen.getByRole('alert').textContent;

  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { console.error.mockRestore(); });

  it.each([['en', 'Alfa mia', 'Unsaved note: "Alfa mia".'], ['en', ' ', 'Unsaved note: "Untitled".'], ['es', 'Alfa mia', 'Nota sin guardar: "Alfa mia".']])(
    'nota (%s, "%s")', async (language, value, message) => {
      localStorage.setItem('app_language', language);
      bloc.state = { bloc: { projects: {}, loose: {}, notes }, ready: true, error: null, store: failing() };
      render(<LanguageProvider><BlocView data={{ priorityAnalysis: [] }} currentUser={{ uid: 'u1' }} userProfile={{ designerName: 'Ana' }} /></LanguageProvider>);
      fireEvent.click(screen.getByRole('tab', { name: /notes|notas/i }));
      open('Alfa');
      type(screen.getByRole('textbox', { name: /note title|título de la nota/i }), value);
      await tick(600);
      expect(alert()).toContain(message);
    },
  );

  it.each([['en', 'Unsaved private notes: Casa Perez.'], ['es', 'Apuntes privados sin guardar: Casa Perez.']])(
    'apuntes (%s)', async (language, message) => {
      localStorage.setItem('app_language', language);
      bloc.state = { bloc: { projects: {}, loose: {}, notes: {} }, ready: true, error: null, store: failing() };
      render(<LanguageProvider><BlocView data={{ priorityAnalysis: casas }} currentUser={{ uid: 'u1' }} userProfile={{ designerName: 'Ana' }} /></LanguageProvider>);
      fireEvent.click(screen.getByRole('tab', { name: /projects|proyectos/i }));
      fireEvent.click(screen.getByRole('button', { name: /Casa Perez/ }));
      type(screen.getByRole('textbox', { name: /private notes|apuntes privados/i }), 'x');
      await tick(600);
      expect(alert()).toContain(message);
    },
  );
});

describe('IA en las notas', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('manda el texto en pantalla, los proyectos activos y el author, sin editar la nota', async () => {
    const fetchMock = stubAi(reply(aiNotes));
    const { store } = await mountAi();
    type(body(), 'sin guardar aun');
    processNote();
    await tick(0);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/bloc');
    expect(sentBody(fetchMock)).toEqual({
      mode: 'note',
      text: 'Alfa\n\nsin guardar aun',
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      language: 'en',
      author: 'Ana',
      projects: [
        { key: '100', name: 'Casa Perez', install: '2099-03-01' },
        { key: '200', name: 'Casa Gomez', install: '2099-04-01' },
      ],
    });
    expect(screen.getByText('Resumen')).toBeTruthy();
    expect(store.addMilestones).not.toHaveBeenCalled();
    await tick(600);
    expect(store.saveNote.mock.calls).toEqual([['a', { title: 'Alfa', body: 'sin guardar aun' }]]);
  });

  it('confirmar un hito propuesto llama addMilestones una sola vez y queda en Hecho', async () => {
    stubAi(reply(aiNotes));
    const { store } = await mountAi();
    processNote();
    await tick(0);
    fireEvent.click(addButton());
    fireEvent.click(addButton());
    await tick(0);
    expect(store.addMilestones.mock.calls).toEqual([
      [expect.objectContaining({ key: '100' }), [{ title: 'Llamar', due: '2099-01-05' }]],
    ]);
    expect(addButton().textContent).toBe('Done');
    expect(addButton().disabled).toBe(true);
    // Cambiar de pestaña y volver no rehabilita el botón.
    fireEvent.click(screen.getByRole('tab', { name: /projects/i }));
    fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
    expect(addButton().textContent).toBe('Done');
  });

  it.each([['200', expect.objectContaining({ key: '200' })], ['loose', null]])(
    'se puede cambiar el destino a %s antes de confirmar', async (value, expected) => {
      stubAi(reply(aiNotes));
      const { store } = await mountAi();
      processNote();
      await tick(0);
      expect(target().value).toBe('100');
      type(target(), value);
      fireEvent.click(addButton());
      await tick(0);
      expect(store.addMilestones.mock.calls[0][0]).toEqual(expected);
    },
  );

  it('si escribir falla, la propuesta no queda en Hecho y se puede reintentar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubAi(reply(aiNotes));
    const store = aiStore();
    store.addMilestones.mockRejectedValueOnce(new Error('no'));
    await mountAi(store);
    processNote();
    await tick(0);
    fireEvent.click(addButton());
    await tick(0);
    expect(addButton().textContent).toBe('Add milestone');
    expect(addButton().disabled).toBe(false);
    fireEvent.click(addButton());
    await tick(0);
    expect(store.addMilestones).toHaveBeenCalledTimes(2);
    console.error.mockRestore();
  });

  it.each([413, 422])('%i avisa que hay que dividir el texto', async (status) => {
    stubAi(reply({}, status));
    await mountAi();
    processNote();
    await tick(0);
    expect(screen.getByRole('alert').textContent).toMatch(/too much text.*split/i);
  });

  it('pedir de nuevo deja las propuestas hasta que llegue la respuesta buena', async () => {
    const second = deferred();
    stubAi(reply(aiNotes), second.promise);
    await mountAi();
    processNote();
    await tick(0);
    processNote();
    await tick(0);
    expect(screen.getByText('Llamar')).toBeTruthy();
    await act(async () => { second.resolve(reply({}, 429)); });
    await tick(0);
    expect(screen.getByRole('alert').textContent).toMatch(/too many requests/i);
    expect(screen.getByText('Llamar')).toBeTruthy();
    expect(screen.getByText('Resumen')).toBeTruthy();
  });

  it('un hito ya agregado vuelve como Hecho, tambien despues de una respuesta sin el', async () => {
    const other = { summary: '', actions: [{ kind: 'milestone', projectKey: '100', title: 'Otro', due: '' }] };
    const again = { summary: '', actions: [{ ...aiNotes.actions[0], projectKey: '200' }] };
    stubAi(reply(aiNotes), reply(other), reply(again));
    const { store } = await mountAi();
    processNote();
    await tick(0);
    fireEvent.click(addButton());
    await tick(0);
    processNote();
    await tick(0);
    expect(addButton().textContent).toBe('Add milestone');
    processNote();
    await tick(0);
    expect(addButton().textContent).toBe('Done');
    expect(target().value).toBe('100');
    expect(store.addMilestones).toHaveBeenCalledTimes(1);
  });

  it('borrado el hito, la propuesta se puede volver a agregar; archivado el proyecto no', async () => {
    stubAi(reply(aiNotes));
    const store = aiStore();
    store.addMilestones.mockResolvedValue(['m1']);
    const { rerender } = await mountAi(store);
    const show = (projects) => {
      bloc.state = { ...bloc.state, bloc: { ...bloc.state.bloc, projects } };
      rerender(<LanguageProvider><BlocView data={{ priorityAnalysis: casas }} currentUser={{ uid: 'u1' }} userProfile={{ designerName: 'Ana' }} /></LanguageProvider>);
    };
    const milestones = { m1: { title: 'Llamar', due: '2099-01-05', createdAt: 1 } };
    processNote();
    await tick(0);
    show({ 100: { so: '100', milestones } });
    fireEvent.click(addButton());
    await tick(0);
    expect(addButton().textContent).toBe('Done');
    show({ 100: { so: '100', milestones, delivered: true } });
    expect(addButton().textContent).toBe('Done');
    show({ 100: { so: '100' } });
    expect(addButton().textContent).toBe('Add milestone');
    expect(addButton().disabled).toBe(false);
  });

  it.each([['otra fecha', { due: '2099-01-06' }], ['otro titulo', { title: 'Llamar ya' }]])(
    'con %s es una propuesta nueva', async (_, change) => {
      stubAi(reply(aiNotes), reply({ summary: '', actions: [{ ...aiNotes.actions[0], ...change }] }));
      await mountAi();
      processNote();
      await tick(0);
      fireEvent.click(addButton());
      await tick(0);
      processNote();
      await tick(0);
      expect(addButton().textContent).toBe('Add milestone');
    },
  );

  it('agregado, sigue mostrando su proyecto aunque despues se archive', async () => {
    stubAi(reply(aiNotes));
    const { archive } = await mountAi();
    processNote();
    await tick(0);
    fireEvent.click(addButton());
    await tick(0);
    archive('100');
    expect(target().value).toBe('100');
    expect(target().selectedOptions[0].textContent).toBe('Casa Perez');
  });

  it('un evento muestra su fin y su descripcion', async () => {
    const event = (title, start, end, allDay, description = '') => (
      { kind: 'event', title, start, end, allDay, location: '', description }
    );
    stubAi(reply({
      summary: '',
      actions: [
        event('Visita', '2099-01-05T15:00:00', '2099-01-05T16:30:00', false, 'llevar metro'),
        event('Feria', '2099-01-05', '2099-01-08', true),
        event('Franco', '2099-02-01', '2099-02-02', true),
        event('Guardia', '2099-03-01T22:00:00', '2099-03-02T06:00:00', false),
      ],
    }));
    await mountAi();
    processNote();
    await tick(0);
    const card = (name) => screen.getByText(name).closest('li').textContent;
    expect(card('Visita')).toContain('Jan 05, 2099 · 15:00 – 16:30');
    expect(card('Visita')).toContain('llevar metro');
    expect(card('Feria')).toContain('Jan 05, 2099 – Jan 07, 2099 · all day');
    expect(card('Franco')).not.toContain('–');
    expect(card('Guardia')).toContain('Mar 01, 2099 · 22:00 – Mar 02, 2099 · 06:00');
  });

  it.each([
    [429, /too many requests/i],
    [503, /not available/i],
    [403, /not available/i],
    [502, /could not get an answer/i],
    [500, /could not get an answer/i],
  ])('si la IA falla (%i) se ve el error y la nota queda intacta', async (status, message) => {
    stubAi(reply({ error: 'x' }, status));
    const { store } = await mountAi();
    processNote();
    await tick(0);
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(body().value).toBe('uno');
    await tick(600);
    expect(store.saveNote).not.toHaveBeenCalled();
  });

  it('sin red tambien avisa', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await mountAi();
    processNote();
    await tick(0);
    expect(screen.getByRole('alert').textContent).toMatch(/could not get an answer/i);
  });

  it('sin acciones lo dice', async () => {
    stubAi(reply({ summary: '', actions: [] }));
    await mountAi();
    processNote();
    await tick(0);
    expect(screen.getByText(/nothing to propose/i)).toBeTruthy();
  });

  it('una nota vacia no llama a la IA', async () => {
    const fetchMock = stubAi();
    await mountAi(aiStore(), { a: { title: 'Alfa', body: '', updated: 1 } });
    type(title(), '  ');
    processNote();
    await tick(0);
    expect(screen.getByText(/note is empty/i)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('la respuesta que llega tarde no aparece bajo otra nota', async () => {
    const answer = deferred();
    stubAi(answer.promise);
    await mountAi();
    processNote();
    open('Beta');
    await act(async () => { answer.resolve(reply(aiNotes)); });
    await tick(0);
    expect(screen.queryByText('Resumen')).toBeNull();
    expect(screen.getByRole('button', { name: /turn into actions/i }).disabled).toBe(false);
    open('Alfa');
    expect(screen.getByText('Resumen')).toBeTruthy();
  });

  it('borrada la nota antes de la respuesta, no aparece en ningun lado', async () => {
    const answer = deferred();
    stubAi(answer.promise);
    const { update } = await mountAi();
    processNote();
    deleteNote();
    update({ b: notes.b });
    open('Beta');
    await act(async () => { answer.resolve(reply(aiNotes)); });
    await tick(0);
    expect(screen.queryByText('Resumen')).toBeNull();
  });

  it('eventos y mails son links que se abren aparte', async () => {
    stubAi(reply({
      summary: '',
      actions: [
        { kind: 'event', title: 'Visita', start: '2099-01-05T15:00:00', end: '2099-01-05T16:00:00', allDay: false, location: '', description: '' },
        { kind: 'draft', to: '', subject: 'Hola', body: 'Texto' },
      ],
    }));
    const { store } = await mountAi();
    processNote();
    await tick(0);
    const calendar = screen.getByRole('link', { name: /calendar/i });
    const mail = screen.getByRole('link', { name: /gmail/i });
    expect(calendar.href).toContain('calendar.google.com');
    expect(mail.href).toContain('mail.google.com');
    [calendar, mail].forEach((link) => {
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
    });
    expect(store.addMilestones).not.toHaveBeenCalled();
  });
});

describe('sugerir hitos en un proyecto', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const suggestion = { milestones: [{ title: 'Cortar placas', due: '2099-02-01', why: 'antes de armar' }] };
  const openProject = async (store = aiStore(), name = 'Casa Perez') => {
    await mountAi(store);
    fireEvent.click(screen.getByRole('tab', { name: /projects/i }));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
    return store;
  };
  const suggest = () => fireEvent.click(screen.getByRole('button', { name: /suggest milestones/i }));

  it('propone, y solo el clic agrega (una vez)', async () => {
    const fetchMock = stubAi(reply(suggestion));
    const store = await openProject();
    type(screen.getByRole('textbox', { name: /private notes/i }), 'ojo con el techo');
    suggest();
    await tick(0);
    expect(sentBody(fetchMock)).toMatchObject({
      mode: 'milestones',
      language: 'en',
      project: { name: 'Casa Perez', install: '2099-03-01', privateNotes: 'ojo con el techo', milestones: [] },
    });
    expect(screen.getByText(/antes de armar/)).toBeTruthy();
    expect(store.addMilestones).not.toHaveBeenCalled();
    fireEvent.click(addButton());
    fireEvent.click(addButton());
    await tick(0);
    expect(store.addMilestones.mock.calls).toEqual([
      [expect.objectContaining({ key: '100' }), [{ title: 'Cortar placas', due: '2099-02-01' }]],
    ]);
    expect(addButton().textContent).toBe('Done');
  });

  it('la respuesta tardia no aparece en otro proyecto', async () => {
    const answer = deferred();
    stubAi(answer.promise);
    await openProject();
    suggest();
    fireEvent.click(screen.getByRole('button', { name: /^back$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Casa Gomez/ }));
    await act(async () => { answer.resolve(reply(suggestion)); });
    await tick(0);
    expect(screen.queryByText('Cortar placas')).toBeNull();
  });

  it('sin propuestas y con error muestra cada mensaje', async () => {
    stubAi(reply({ milestones: [] }), reply({}, 429));
    await openProject();
    suggest();
    await tick(0);
    expect(screen.getByText(/nothing to propose/i)).toBeTruthy();
    suggest();
    await tick(0);
    expect(screen.getByRole('alert').textContent).toMatch(/too many requests/i);
  });
});
