// @vitest-environment jsdom
// Mi Bloc sin conexion: la promesa de RTDB no se resuelve nunca, asi que hay
// que decirlo en vez de dejar que parezca guardado.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

const bloc = vi.hoisted(() => ({ state: null }));
vi.mock('../../bloc/useBloc', () => ({ useBloc: () => bloc.state }));

import { LanguageProvider } from '../../utils/LanguageContext';
import BlocView from '../BlocView';

const notes = { a: { title: 'Alfa', body: 'uno', updated: 1 } };
const casa = { so: '100', name: 'Casa Perez', eng: 'Ana', install: '2099-03-01', status: 'ENGINEERING' };

// Un usuario por test: lo que queda en vuelo se recuerda por uid.
let uid = 0;
let inFlight;
const write = () => new Promise((resolve, reject) => { inFlight.push({ resolve, reject }); });
const store = () => ({
  addMilestones: vi.fn(write), saveNote: vi.fn(write), savePrivateNotes: vi.fn(write), patchMilestone: vi.fn(write),
});
const setBloc = (extra) => {
  bloc.state = {
    bloc: { projects: {}, loose: { m: { title: 'Medir', due: '', createdAt: 1 } }, notes },
    ready: true, error: null, offline: false, store: store(), ...bloc.state, ...extra,
  };
};
const tree = () => (
  <LanguageProvider>
    <BlocView data={{ priorityAnalysis: [casa] }} currentUser={{ uid: `off-${uid}` }} userProfile={{ designerName: 'Ana' }} />
  </LanguageProvider>
);
const mount = () => {
  const view = render(tree());
  return { ...view, set: (extra) => { setBloc(extra); view.rerender(tree()); } };
};
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const confirmAll = async () => { inFlight.forEach((w) => w.resolve()); inFlight = []; await tick(0); };
const status = () => screen.getByRole('status').textContent;
const addLoose = () => {
  const field = screen.getByRole('textbox', { name: /new loose task/i });
  fireEvent.change(field, { target: { value: 'Tornillos' } });
  fireEvent.submit(field.closest('form'));
};
const openNote = () => {
  fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
  fireEvent.click(screen.getByRole('button', { name: /^Alfa/ }));
};
const typeBody = (value) => fireEvent.change(screen.getByRole('textbox', { name: /note text/i }), { target: { value } });
const asks = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(() => {
  uid += 1;
  inFlight = [];
  bloc.state = null;
  setBloc();
  localStorage.clear();
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await confirmAll();
  cleanup();
  vi.useRealTimers();
  console.error.mockRestore();
});

describe('linea de estado del guardado', () => {
  it('una escritura normal no muestra nada', async () => {
    mount();
    addLoose();
    await tick(1000);
    expect(status()).toBe('');
    await confirmAll();
    await tick(5000);
    expect(status()).toBe('');
  });

  it('demorada mas de 3 s lo dice, sin el aviso rojo, y se va sola', async () => {
    mount();
    addLoose();
    await tick(3000);
    expect(status()).toMatch(/not saved yet.*keep the app open/i);
    expect(screen.queryByRole('alert')).toBeNull();
    await confirmAll();
    expect(status()).toBe('');
  });

  it('sin conexion: suave sin nada pendiente, y avisa en seguida al escribir', async () => {
    const { set } = mount();
    set({ offline: true });
    expect(status()).toMatch(/no connection/i);
    expect(status()).not.toMatch(/not saved/i);
    addLoose();
    await tick(0);
    expect(status()).toMatch(/not saved yet/i);
    set({ offline: false });
    await confirmAll();
    expect(status()).toBe('');
  });

  it('si falla queda el aviso rojo y no el de pendiente', async () => {
    mount();
    addLoose();
    await tick(3000);
    inFlight.pop().reject(new Error('no'));
    await tick(0);
    expect(status()).toBe('');
    expect(screen.getByRole('alert').textContent).toMatch(/could not save/i);
  });

  it('salir de Mi Bloc y volver sigue diciendo que falta guardar', async () => {
    const { unmount } = mount();
    addLoose();
    await tick(3000);
    unmount();
    expect(asks()).toBe(true);
    mount();
    expect(status()).toMatch(/not saved yet/i);
    await confirmAll();
    expect(status()).toBe('');
    expect(asks()).toBe(false);
  });

  it('en español', async () => {
    localStorage.setItem('app_language', 'es');
    setBloc({ offline: true });
    mount();
    expect(status()).toMatch(/sin conexión/i);
  });
});

describe('pantalla de carga', () => {
  it('sin conexion explica que carga cuando vuelva', () => {
    setBloc({ ready: false });
    const { set } = mount();
    expect(status()).toMatch(/loading/i);
    set({ offline: true });
    expect(status()).toMatch(/no connection.*load/i);
    set({ offline: false, ready: true });
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(0);
  });
});

describe('preguntar antes de cerrar', () => {
  it('desde la primera tecla de una nota hasta que se confirma', async () => {
    mount();
    openNote();
    expect(asks()).toBe(false);
    typeBody('dos');
    expect(asks()).toBe(true);
    await tick(600);
    expect(asks()).toBe(true);
    await confirmAll();
    expect(asks()).toBe(false);
  });

  it('un guardado de nota rechazado sigue siendo texto sin guardar', async () => {
    const { unmount } = mount();
    openNote();
    typeBody('dos');
    await tick(600);
    inFlight.pop().reject(new Error('no'));
    await tick(0);
    expect(asks()).toBe(true);
    // Ya sin la vista no queda nada que se pueda guardar.
    unmount();
    await confirmAll();
    expect(asks()).toBe(false);
  });

  it('el borrador de una nota borrada en otro equipo no pregunta para siempre', async () => {
    const { set } = mount();
    openNote();
    typeBody('dos');
    set({ bloc: { ...bloc.state.bloc, notes: {} } });
    await tick(600);
    expect(asks()).toBe(false);
  });

  it('un titulo a medio editar tambien', async () => {
    mount();
    const field = screen.getByDisplayValue('Medir');
    fireEvent.change(field, { target: { value: 'Medir bien' } });
    expect(asks()).toBe(true);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(asks()).toBe(false);
  });

  it('apuntes privados', async () => {
    mount();
    fireEvent.click(screen.getByRole('tab', { name: /projects/i }));
    fireEvent.click(screen.getByRole('button', { name: /Casa Perez/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /private notes/i }), { target: { value: 'x' } });
    expect(asks()).toBe(true);
    await tick(600);
    await confirmAll();
    expect(asks()).toBe(false);
  });
});
