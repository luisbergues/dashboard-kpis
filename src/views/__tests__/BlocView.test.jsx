// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';

const bloc = vi.hoisted(() => ({ state: null }));
vi.mock('../../bloc/useBloc', () => ({ useBloc: () => bloc.state }));

import { LanguageProvider } from '../../utils/LanguageContext';
import { ThemeProvider } from '../../utils/ThemeContext';
import Navbar from '../../components/Navbar';
import BlocView from '../BlocView';

const data = {
  priorityAnalysis: [
    { so: '100', name: 'Casa Perez', eng: 'Ana', designer: 'Dora', install: '2099-03-01', status: 'ENGINEERING' },
    { so: '200', name: 'Casa Ajena', eng: 'Beto', designer: 'Dora', install: '2099-03-02', status: 'ENGINEERING' },
  ],
};

const spyStore = () => Object.fromEntries([
  'addMilestones', 'patchMilestone', 'removeMilestone', 'addSub', 'patchSub', 'removeSub',
  'unpinAll', 'setDelivered', 'savePrivateNotes', 'createNote', 'saveNote', 'removeNote',
].map((name) => [name, vi.fn().mockResolvedValue()]));

const loose = {
  a: { title: 'Primera', due: '2099-01-01', createdAt: 1 },
  b: { title: 'Segunda', due: '2099-01-02', createdAt: 2 },
};

const setBloc = (saved = {}, extra = {}) => {
  bloc.state = {
    bloc: { projects: {}, loose: {}, notes: {}, ...saved },
    ready: true,
    error: null,
    store: spyStore(),
    ...extra,
  };
  return bloc.state.store;
};

const tree = (sheet = data, designerName = 'Ana') => (
  <LanguageProvider>
    <BlocView data={sheet} currentUser={{ uid: 'u1' }} userProfile={{ designerName, role: 'engineer' }} />
  </LanguageProvider>
);
const view = () => render(tree());

const openTab = (name) => fireEvent.click(screen.getByRole('tab', { name }));
const openProject = (name) => fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
const row = (title) => screen.getByDisplayValue(title).closest('li');
const settle = () => act(async () => {});

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('BlocView', () => {
  it('muestra el proyecto asignado y no el ajeno', () => {
    setBloc();
    view();
    openTab(/projects/i);
    expect(screen.getByText('Casa Perez')).toBeTruthy();
    expect(screen.queryByText('Casa Ajena')).toBeNull();
  });

  it('cargando y error no se confunden con una lista vacia', () => {
    setBloc({}, { ready: false });
    view();
    expect(screen.getByRole('status').textContent).toMatch(/loading/i);
    expect(screen.queryByRole('tab')).toBeNull();
    cleanup();
    setBloc({}, { error: new Error('PERMISSION_DENIED') });
    view();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByText(/no pending/i)).toBeNull();
  });

  it('agregar tarea suelta llama addMilestones(null, [{ title, due }]) y limpia el campo', async () => {
    const store = setBloc();
    view();
    const title = screen.getByRole('textbox', { name: /new loose task/i });
    fireEvent.change(title, { target: { value: '  Comprar tornillos ' } });
    fireEvent.change(screen.getByLabelText(/due date for the new task/i), { target: { value: '2099-02-01' } });
    fireEvent.submit(title.closest('form'));
    expect(store.addMilestones).toHaveBeenCalledWith(null, [{ title: 'Comprar tornillos', due: '2099-02-01' }]);
    expect(title.value).toBe('');
    await settle();
  });

  it('un titulo en blanco no llama', () => {
    const store = setBloc();
    view();
    const title = screen.getByRole('textbox', { name: /new loose task/i });
    fireEvent.change(title, { target: { value: '   ' } });
    fireEvent.submit(title.closest('form'));
    expect(store.addMilestones).not.toHaveBeenCalled();
  });

  it('si guardar falla se ve un aviso y vuelve el texto', async () => {
    const store = setBloc();
    store.addMilestones.mockRejectedValue(new Error('PERMISSION_DENIED'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    view();
    const title = screen.getByRole('textbox', { name: /new loose task/i });
    fireEvent.change(title, { target: { value: 'Importante' } });
    fireEvent.submit(title.closest('form'));
    await settle();
    expect(screen.getByRole('alert').textContent).toMatch(/could not save/i);
    expect(title.value).toBe('Importante');
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByRole('alert')).toBeNull();
    console.error.mockRestore();
  });

  it('tildar un hito llama patchMilestone con done: true', () => {
    const store = setBloc({ loose });
    view();
    fireEvent.click(within(row('Primera')).getByRole('checkbox'));
    expect(store.patchMilestone).toHaveBeenCalledWith(null, 'a', { done: true });
  });

  it('flecha arriba en la segunda fila llama patchMilestone con pos: 1', () => {
    const store = setBloc({ loose });
    view();
    fireEvent.click(within(row('Segunda')).getByRole('button', { name: /move up/i }));
    expect(store.patchMilestone).toHaveBeenCalledWith(null, 'b', { pos: 1 });
  });

  it('flecha abajo y arrastre usan el indice de la lista completa', () => {
    const store = setBloc({ loose });
    view();
    fireEvent.click(within(row('Primera')).getByRole('button', { name: /move down/i }));
    expect(store.patchMilestone).toHaveBeenLastCalledWith(null, 'a', { pos: 2 });

    const saved = {};
    const dataTransfer = {
      get types() { return Object.keys(saved); },
      setData: (type, value) => { saved[type] = value; },
      getData: (type) => saved[type] || '',
    };
    fireEvent.dragStart(row('Segunda').querySelector('[draggable="true"]'), { dataTransfer });
    fireEvent.dragOver(row('Primera'), { dataTransfer });
    fireEvent.drop(row('Primera'), { dataTransfer });
    expect(store.patchMilestone).toHaveBeenLastCalledWith(null, 'b', { pos: 1 });
  });

  it('en los extremos las flechas no escriben', () => {
    const store = setBloc({ loose });
    view();
    fireEvent.click(within(row('Primera')).getByRole('button', { name: /move up/i }));
    fireEvent.click(within(row('Segunda')).getByRole('button', { name: /move down/i }));
    expect(store.patchMilestone).not.toHaveBeenCalled();
  });

  it('con busqueda, filtro u otra pestaña no hay flechas ni arrastre', () => {
    setBloc({ loose });
    const { container } = view();
    const noReorder = () => {
      expect(screen.queryByRole('button', { name: /move up/i })).toBeNull();
      expect(container.querySelector('[draggable="true"]')).toBeNull();
    };
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'Seg' } });
    expect(screen.queryByDisplayValue('Primera')).toBeNull();
    noReorder();
    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'loose' } });
    noReorder();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } });
    openTab(/this week/i);
    noReorder();
  });

  it('soltar uno o todos los fijados', () => {
    const store = setBloc({ loose: { ...loose, a: { ...loose.a, pos: 2, pinnedAt: 5 } } });
    view();
    fireEvent.click(within(row('Primera')).getByRole('button', { name: /unpin/i }));
    expect(store.patchMilestone).toHaveBeenCalledWith(null, 'a', { pos: null });
    fireEvent.click(screen.getByRole('button', { name: /release all/i }));
    expect(store.unpinAll).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ m: expect.objectContaining({ id: 'a' }) })]));
  });

  it('editar el titulo guarda al salir, Escape revierte y un snapshot no pisa lo escrito', () => {
    const store = setBloc({ loose });
    const { rerender } = view();
    const input = screen.getByDisplayValue('Primera');

    fireEvent.change(input, { target: { value: 'Escribiendo' } });
    bloc.state = { ...bloc.state, bloc: { ...bloc.state.bloc, loose: { ...loose, a: { ...loose.a, title: 'Remota' } } } };
    rerender(tree());
    expect(input.value).toBe('Escribiendo');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('Remota');
    fireEvent.blur(input);
    expect(store.patchMilestone).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);
    expect(input.value).toBe('Remota');
    expect(store.patchMilestone).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: ' Nueva ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(store.patchMilestone.mock.calls).toEqual([[null, 'a', { title: 'Nueva' }]]);
  });

  it('la fecha se guarda al salir y no con cada tecla', () => {
    const store = setBloc({ loose });
    view();
    const date = within(row('Primera')).getByLabelText(/^due date$/i);
    fireEvent.change(date, { target: { value: '0002-01-01' } });
    expect(store.patchMilestone).not.toHaveBeenCalled();
    fireEvent.change(date, { target: { value: '2099-05-05' } });
    fireEvent.blur(date);
    expect(store.patchMilestone.mock.calls).toEqual([[null, 'a', { due: '2099-05-05' }]]);
  });

  it('borrar pide un segundo toque dentro de 3 s', () => {
    vi.useFakeTimers();
    const store = setBloc({ loose });
    view();
    const button = () => within(row('Primera')).getByRole('button', { name: /delete/i });
    fireEvent.click(button());
    act(() => { vi.advanceTimersByTime(3100); });
    fireEvent.click(button());
    expect(store.removeMilestone).not.toHaveBeenCalled();
    fireEvent.click(button());
    expect(store.removeMilestone).toHaveBeenCalledWith(null, 'a');
  });

  it('subtareas: agregar, tildar', async () => {
    const store = setBloc({ loose: { a: { ...loose.a, subs: { s: { title: 'Paso', createdAt: 1 } } } } });
    view();
    fireEvent.click(within(row('Primera')).getByRole('button', { name: /subtasks/i }));
    fireEvent.click(within(row('Paso')).getByRole('checkbox'));
    expect(store.patchSub).toHaveBeenCalledWith(null, 'a', 's', { done: true });
    const input = screen.getByRole('textbox', { name: /new subtask/i });
    fireEvent.change(input, { target: { value: 'Otro' } });
    fireEvent.submit(input.closest('form'));
    expect(store.addSub).toHaveBeenCalledWith(null, 'a', 'Otro');
    await settle();
  });

  it('Marcar entregado llama setDelivered(project, true)', () => {
    const store = setBloc();
    view();
    openTab(/projects/i);
    openProject('Casa Perez');
    fireEvent.click(screen.getByRole('button', { name: /mark delivered/i }));
    expect(store.setDelivered).toHaveBeenCalledWith(expect.objectContaining({ key: '100' }), true);
  });

  it('nombre e instalacion no son editables', () => {
    setBloc();
    view();
    openTab(/projects/i);
    openProject('Casa Perez');
    expect(screen.queryByDisplayValue('Casa Perez')).toBeNull();
    expect(screen.queryByDisplayValue('2099-03-01')).toBeNull();
    expect(screen.getByText('Dora')).toBeTruthy();
    expect(screen.getByText(/mar 01, 2099/i)).toBeTruthy();
  });

  it('los apuntes privados se guardan al salir solo si cambiaron', () => {
    const store = setBloc();
    view();
    openTab(/projects/i);
    openProject('Casa Perez');
    const notes = screen.getByRole('textbox', { name: /private notes/i });
    fireEvent.blur(notes);
    expect(store.savePrivateNotes).not.toHaveBeenCalled();
    fireEvent.change(notes, { target: { value: 'llamar\n' } });
    fireEvent.blur(notes);
    expect(store.savePrivateNotes).toHaveBeenCalledWith(expect.objectContaining({ key: '100' }), 'llamar\n');
  });

  it('un archivado completed no ofrece volver a activos, uno delivered si', () => {
    const store = setBloc({
      projects: {
        300: { so: '300', name: 'Obra Entregada', delivered: true, deliveredAt: 1 },
        400: { so: '400', name: 'Obra Vieja', privateNotes: 'x' },
        500: {
          so: '500', name: 'Obra Con Hitos', delivered: true, deliveredAt: 2,
          milestones: { m: { title: 'Hito archivado', createdAt: 1 } },
        },
      },
    });
    view();
    openTab(/archived/i);
    const card = (name) => screen.getByText(name).closest('li');
    expect(within(card('Obra Vieja')).queryByRole('button', { name: /back to active/i })).toBeNull();
    fireEvent.click(within(card('Obra Entregada')).getByRole('button', { name: /back to active/i }));
    expect(store.setDelivered).toHaveBeenCalledWith(expect.objectContaining({ key: '300' }), false);
    openProject('Obra Con Hitos');
    expect(screen.getByText('Hito archivado')).toBeTruthy();
    expect(screen.queryByDisplayValue('Hito archivado')).toBeNull();
    expect(screen.queryByRole('button', { name: /move up|delete/i })).toBeNull();
  });

  it('las pestañas se recorren con el teclado', () => {
    setBloc();
    view();
    const first = screen.getByRole('tab', { name: /priorities/i });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const next = screen.getByRole('tab', { name: /projects/i });
    expect(next.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(next);
    expect(first.tabIndex).toBe(-1);
  });
});

const withProject = (extra = {}) => ({
  projects: {
    100: {
      so: '100', name: 'Casa Perez',
      milestones: {
        p1: { title: 'Medir', due: '2098-01-01', createdAt: 1 },
        p2: { title: 'Cortar', due: '2098-01-02', createdAt: 2 },
      },
      ...extra,
    },
  },
});
const completedSheet = {
  priorityAnalysis: data.priorityAnalysis.map((p) => (p.so === '100' ? { ...p, status: 'Completed' } : p)),
};
const projectArg = expect.objectContaining({ key: '100', so: '100' });
const notesBox = () => screen.getByRole('textbox', { name: /private notes/i });
const openCasa = () => { openTab(/projects/i); openProject('Casa Perez'); };

describe('borrador sin guardar al desmontarse el campo', () => {
  it('si un refresco archiva el proyecto, se guarda una vez en ese proyecto', () => {
    const store = setBloc(withProject());
    const { rerender } = view();
    openCasa();
    fireEvent.change(notesBox(), { target: { value: 'a medio escribir' } });
    fireEvent.change(screen.getByDisplayValue('Medir'), { target: { value: 'Medir bien' } });
    rerender(tree(completedSheet));
    expect(store.savePrivateNotes.mock.calls).toEqual([[projectArg, 'a medio escribir']]);
    expect(store.patchMilestone.mock.calls).toEqual([[projectArg, 'p1', { title: 'Medir bien' }]]);
  });

  it('Enter y despues desmontar guarda una sola vez', () => {
    const store = setBloc(withProject());
    const { rerender } = view();
    openCasa();
    const input = screen.getByDisplayValue('Medir');
    fireEvent.change(input, { target: { value: 'Medir bien' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    rerender(tree(completedSheet));
    expect(store.patchMilestone).toHaveBeenCalledTimes(1);
  });

  it('Escape y despues desmontar no guarda', () => {
    const store = setBloc(withProject());
    const { rerender } = view();
    openCasa();
    const input = screen.getByDisplayValue('Medir');
    fireEvent.change(input, { target: { value: 'Medir bien' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    rerender(tree(completedSheet));
    expect(store.patchMilestone).not.toHaveBeenCalled();
  });

  it('borrar un hito con el titulo sin guardar no lo resucita', () => {
    const store = setBloc({ loose });
    const { rerender } = view();
    fireEvent.change(screen.getByDisplayValue('Primera'), { target: { value: 'Otro nombre' } });
    const item = screen.getByDisplayValue('Otro nombre').closest('li');
    fireEvent.click(within(item).getByRole('button', { name: /delete/i }));
    fireEvent.click(within(item).getByRole('button', { name: /tap again/i }));
    bloc.state = { ...bloc.state, bloc: { ...bloc.state.bloc, loose: { b: loose.b } } };
    rerender(tree());
    expect(store.removeMilestone).toHaveBeenCalledWith(null, 'a');
    expect(store.patchMilestone).not.toHaveBeenCalled();
  });

  it('borrar una subtarea con el titulo sin guardar no la resucita', () => {
    const withSub = { a: { ...loose.a, subs: { s: { title: 'Paso', createdAt: 1 } } } };
    const store = setBloc({ loose: withSub });
    const { rerender } = view();
    fireEvent.click(within(row('Primera')).getByRole('button', { name: /subtasks/i }));
    fireEvent.change(screen.getByDisplayValue('Paso'), { target: { value: 'Paso dos' } });
    const item = screen.getByDisplayValue('Paso dos').closest('li');
    fireEvent.click(within(item).getByRole('button', { name: /delete/i }));
    fireEvent.click(within(item).getByRole('button', { name: /tap again/i }));
    bloc.state = { ...bloc.state, bloc: { ...bloc.state.bloc, loose: { a: loose.a } } };
    rerender(tree());
    expect(store.removeSub).toHaveBeenCalledWith(null, 'a', 's');
    expect(store.patchSub).not.toHaveBeenCalled();
  });
});

describe('hitos de proyecto', () => {
  it('tildar y mover desde Prioridades pasan el proyecto', () => {
    const store = setBloc(withProject());
    view();
    fireEvent.click(within(row('Medir')).getByRole('checkbox'));
    expect(store.patchMilestone).toHaveBeenLastCalledWith(projectArg, 'p1', { done: true });
    fireEvent.click(within(row('Cortar')).getByRole('button', { name: /move up/i }));
    expect(store.patchMilestone).toHaveBeenLastCalledWith(projectArg, 'p2', { pos: 1 });
  });

  it('agregar desde el detalle pasa el proyecto', async () => {
    const store = setBloc();
    view();
    openCasa();
    const input = screen.getByRole('textbox', { name: /new milestone/i });
    fireEvent.change(input, { target: { value: 'Pedir herrajes' } });
    fireEvent.submit(input.closest('form'));
    expect(store.addMilestones).toHaveBeenCalledWith(projectArg, [{ title: 'Pedir herrajes', due: '' }]);
    await settle();
  });
});

describe('fallos al guardar', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { console.error.mockRestore(); });

  const fields = () => ({
    title: screen.getByRole('textbox', { name: /new loose task/i }),
    due: screen.getByLabelText(/due date for the new task/i),
  });
  const add = (title, due = '') => {
    fireEvent.change(fields().title, { target: { value: title } });
    fireEvent.change(fields().due, { target: { value: due } });
    fireEvent.submit(fields().title.closest('form'));
  };
  const deferred = () => {
    let reject;
    const promise = new Promise((_, no) => { reject = no; });
    return { promise, reject };
  };

  it.each([
    ['titulo', 'title', 'Otra'],
    ['fecha', 'due', '2099-09-09'],
  ])('con otro %s ya escrito no se mezclan y el aviso nombra la tarea perdida', async (_, field, typed) => {
    const store = setBloc();
    const first = deferred();
    store.addMilestones.mockReturnValueOnce(first.promise);
    view();
    add('Perdida', '2099-02-01');
    fireEvent.change(fields()[field], { target: { value: typed } });
    await act(async () => { first.reject(new Error('no')); });
    expect(fields()[field].value).toBe(typed);
    expect(fields()[field === 'title' ? 'due' : 'title'].value).toBe('');
    expect(screen.getByRole('alert').textContent).toContain('Perdida');
  });

  it('con los dos campos vacios vuelven titulo y fecha', async () => {
    const store = setBloc();
    store.addMilestones.mockRejectedValue(new Error('no'));
    view();
    add('Importante', '2099-02-01');
    await settle();
    expect([fields().title.value, fields().due.value]).toEqual(['Importante', '2099-02-01']);
    expect(screen.getByRole('alert').textContent).not.toContain('Importante');
  });

  it('el aviso se va con un guardado posterior que sale bien', async () => {
    const store = setBloc({ loose });
    store.patchMilestone.mockRejectedValueOnce(new Error('no'));
    view();
    fireEvent.click(within(row('Primera')).getByRole('checkbox'));
    await settle();
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(within(row('Segunda')).getByRole('checkbox'));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('un segundo fallo se vuelve a anunciar', async () => {
    const store = setBloc({ loose });
    store.patchMilestone.mockRejectedValue(new Error('no'));
    view();
    fireEvent.click(within(row('Primera')).getByRole('checkbox'));
    await settle();
    const first = screen.getByRole('alert');
    fireEvent.click(within(row('Segunda')).getByRole('checkbox'));
    await settle();
    expect(screen.getByRole('alert')).not.toBe(first);
  });
});

describe('fecha a medio borrar', () => {
  it('no borra la fecha guardada', () => {
    const store = setBloc({ loose });
    view();
    const date = within(row('Primera')).getByLabelText(/^due date$/i);
    Object.defineProperty(date, 'validity', { configurable: true, get: () => ({ badInput: true }) });
    fireEvent.change(date, { target: { value: '' } });
    fireEvent.blur(date);
    expect(store.patchMilestone).not.toHaveBeenCalled();
    expect(date.value).toBe('2099-01-01');
  });

  it('borrada del todo si se guarda', () => {
    const store = setBloc({ loose });
    view();
    const date = within(row('Primera')).getByLabelText(/^due date$/i);
    fireEvent.change(date, { target: { value: '' } });
    fireEvent.blur(date);
    expect(store.patchMilestone).toHaveBeenCalledWith(null, 'a', { due: '' });
  });
});

describe('proyectos vacios', () => {
  it.each([
    ['sin proyectos asignados', data, 'Nadie', /no assigned projects/i],
    ['la Sheet vacia', { priorityAnalysis: [] }, 'Ana', /schedule has not loaded/i],
    ['perfil sin nombre', data, '', /profile has no name/i],
  ])('%s tiene su mensaje', (_, sheet, name, message) => {
    setBloc();
    render(tree(sheet, name));
    openTab(/projects/i);
    expect(screen.getByText(message)).toBeTruthy();
  });
});

describe('donde cae lo arrastrado', () => {
  it('marca antes o despues segun de donde venga, y se limpia', () => {
    setBloc({ loose });
    view();
    const saved = {};
    const dataTransfer = {
      get types() { return Object.keys(saved); },
      setData: (type, value) => { saved[type] = value; },
      getData: (type) => saved[type] || '',
    };
    const handle = (title) => row(title).querySelector('[draggable="true"]');

    fireEvent.dragStart(handle('Segunda'), { dataTransfer });
    fireEvent.dragOver(row('Primera'), { dataTransfer });
    expect(row('Primera').className).toContain('drop-before');
    fireEvent.dragLeave(row('Primera'), { dataTransfer });
    expect(row('Primera').className).not.toContain('drop-');
    fireEvent.dragEnd(handle('Segunda'), { dataTransfer });

    fireEvent.dragStart(handle('Primera'), { dataTransfer });
    fireEvent.dragOver(row('Segunda'), { dataTransfer });
    expect(row('Segunda').className).toContain('drop-after');
    fireEvent.drop(row('Segunda'), { dataTransfer });
    expect(row('Segunda').className).not.toContain('drop-');
  });
});

describe('Navbar', () => {
  const nav = (role) => render(
    <LanguageProvider>
      <ThemeProvider>
        <Navbar activeTab="dashboard" setActiveTab={() => {}} userProfile={{ role, designerName: 'Ana' }} isSuperAdmin={false} />
      </ThemeProvider>
    </LanguageProvider>,
  );

  it.each(['engineer', 'administrative', 'engineer_nester'])('Mi Bloc aparece para %s', (role) => {
    nav(role);
    expect(screen.getByRole('button', { name: 'My Pad' })).toBeTruthy();
  });

  it('Mi Bloc no aparece para diseñador', () => {
    nav('designer');
    expect(screen.queryByRole('button', { name: 'My Pad' })).toBeNull();
  });
});
