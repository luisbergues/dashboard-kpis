// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const db = vi.hoisted(() => ({ map: new Map(), broken: false }));
vi.mock('../../jlcheck/toolStore', async (original) => {
  const { createToolStore } = await original();
  const guard = (action) => async (...args) => { if (db.broken) throw new Error('sin espacio'); return action(...args); };
  const backend = {
    get: guard((k) => db.map.get(k)),
    put: guard((k, v) => { db.map.set(k, structuredClone(v)); }),
    remove: guard((k) => { db.map.delete(k); }),
    list: guard((p) => [...db.map].filter(([k]) => k.startsWith(p)).map(([, v]) => v)),
  };
  return { createToolStore: (uid) => createToolStore(uid, backend) };
});

import JlCheckView from '../JlCheckView';
import Navbar from '../../components/Navbar';
import { LanguageProvider } from '../../utils/LanguageContext';
import { ThemeProvider } from '../../utils/ThemeContext';

const data = { priorityAnalysis: [
  { so: '12950', name: 'Smith', eng: 'Ana', status: 'Engineering' },
  { so: '13000', name: 'Lopez', eng: 'Leo', status: 'Engineering' },
] };
const settle = () => act(async () => { await new Promise((r) => { setTimeout(r, 30); }); });
// La plantilla se carga aparte y con la compu ocupada tarda: se espera a que esté.
const loaded = async () => {
  await waitFor(() => expect(document.querySelector('.loading-state')).toBeNull(), { timeout: 15000 });
  await settle(); // los efectos (escuchar a la hoja) corren después de pintar
};
const open = async (uid = 'ana') => {
  render(<LanguageProvider><JlCheckView key={uid} data={data} currentUser={{ uid }} userProfile={{ designerName: 'Ana', role: 'engineer' }} /></LanguageProvider>);
  await loaded();
};
const goTo = async (name) => { fireEvent.click(screen.getByRole('tab', { name })); await loaded(); };
const sheet = () => document.querySelector('.jlc-sheet iframe');
const fromSheet = async (message, source = sheet().contentWindow) => {
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: message, source })); });
  await settle();
};
const nameField = () => screen.getByLabelText(/name to save/i);

beforeEach(() => { localStorage.clear(); db.map.clear(); db.broken = false; vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('generadores', () => {
  it('la hoja va aislada y lo escrito vuelve al cambiar de seccion', async () => {
    await open();
    expect(sheet().getAttribute('sandbox')).not.toContain('allow-same-origin');
    await fromSheet({ type: 'change', html: '<head></head>MI ESS' });
    expect(screen.getByText(/not downloaded yet/i)).toBeTruthy();
    await goTo('IP');
    expect(sheet().srcdoc).not.toContain('MI ESS');
    await goTo('ESS');
    expect(sheet().srcdoc).toContain('MI ESS');
    expect(screen.getByText(/was recovered/i)).toBeTruthy();
  });

  it('ignora mensajes que no vienen de la hoja', async () => {
    await open();
    await fromSheet({ type: 'change', html: 'INTRUSO' }, window);
    expect(db.map.size).toBe(0);
  });

  it('otro usuario en la misma computadora no ve nada', async () => {
    await open('ana');
    await fromSheet({ type: 'change', html: '<head></head>DE ANA' });
    cleanup();
    await open('leo');
    expect(sheet().srcdoc).not.toContain('DE ANA');
  });

  it('guarda con nombre, abre otra vez y "Nuevo" pregunta solo si hay algo sin guardar', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await open();
    await fromSheet({ type: 'change', html: '<head></head>V1' });
    const before = sheet();
    fireEvent.click(screen.getByRole('button', { name: /^new$/i }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(sheet()).toBe(before);

    fireEvent.change(nameField(), { target: { value: 'Smith' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^new$/i }));
    await settle();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(sheet().srcdoc).not.toContain('V1');
    expect(nameField().value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: /^saved/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Smith/ }));
    await settle();
    expect(sheet().srcdoc).toContain('V1');
    expect(nameField().value).toBe('Smith');
  });

  it('completa con el proyecto elegido, los propios primero', async () => {
    await open();
    const post = vi.spyOn(sheet().contentWindow, 'postMessage');
    const pick = screen.getByLabelText(/fill in from a project/i);
    expect(within(pick).getAllByRole('group').map((g) => g.label)).toEqual(['My projects', 'Other projects']);
    fireEvent.change(pick, { target: { value: '12950' } });
    expect(post).toHaveBeenCalledWith({ type: 'fill', id: 'jobNameInput', value: 'SO12950 Smith' }, '*');
    expect(nameField().value).toBe('SO12950 Smith');
  });

  it('rechaza un archivo que no es de esa herramienta', async () => {
    await open();
    const before = sheet().srcdoc;
    const file = new File(['%PDF'], 'ess.pdf');
    file.text = async () => '%PDF';
    fireEvent.change(document.querySelector('input[type=file]'), { target: { files: [file] } });
    await settle();
    expect(screen.getByText(/not an ESS/i)).toBeTruthy();
    expect(sheet().srcdoc).toBe(before);
  });

  it('sin almacenamiento avisa y retiene el cierre', async () => {
    db.broken = true;
    await open();
    await fromSheet({ type: 'change', html: '<head></head>X' });
    expect(screen.getByText(/not letting the app save/i)).toBeTruthy();
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
  });
});

describe('No-Bore', () => {
  const hole = (n) => screen.getByRole('button', { name: new RegExp(`^Hole ${n} `) });

  it('marcar un agujero da los rangos, y siguen al volver', async () => {
    await open();
    await goTo('No-Bore');
    fireEvent.click(hole(40));
    await settle();
    const values = () => [...document.querySelectorAll('.jlc-ranges dd')].map((n) => n.textContent);
    expect(values()).toEqual(['94 1/4"', '49 15/16"', '48 15/16"', '0"']);
    await goTo('ESS');
    await goTo('No-Bore');
    expect(values()).toHaveLength(4);
    fireEvent.click(hole(40));
    expect(values()).toEqual([]);
  });

  it('distribuye, y el tablero compara y se vacia', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await open();
    await goTo('No-Bore');
    for (const [label, value] of [['Start', '10'], ['End', '70'], ['Qty', '2']]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Distribute' }));
    expect([hole(30), hole(50)].map((n) => n.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
    fireEvent.click(screen.getByRole('button', { name: 'Add to board' }));
    fireEvent.click(screen.getByRole('button', { name: /view board/i }));
    const board = screen.getByRole('dialog');
    expect(within(board).getByText('Left side')).toBeTruthy();
    fireEvent.click(within(board).getByRole('button', { name: 'Empty board' }));
    expect(within(board).queryByText('Left side')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('menu', () => {
  it.each([['engineer', true], ['engineer_nester', true], ['administrative', true], ['designer', false]])('%s: %s', (role, visible) => {
    render(<ThemeProvider><LanguageProvider><Navbar activeTab="" setActiveTab={() => {}} userProfile={{ role }} /></LanguageProvider></ThemeProvider>);
    expect(Boolean(screen.queryAllByLabelText('JL Check').length)).toBe(visible);
  });
});
