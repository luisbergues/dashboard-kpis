import { describe, it, expect, vi, afterEach } from 'vitest';
import { createToolStore } from '../toolStore';
import { jobName, projectFill, projectOptions } from '../projectOptions';

const memory = () => {
  const map = new Map();
  return {
    get: async (k) => map.get(k),
    put: async (k, v) => { map.set(k, v); },
    remove: async (k) => { map.delete(k); },
    list: async (prefix) => [...map].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v),
  };
};

afterEach(() => vi.restoreAllMocks());

describe('toolStore', () => {
  it('cada usuario y cada herramienta ven solo lo suyo', async () => {
    const backend = memory();
    const [ana, leo] = [createToolStore('ana', backend), createToolStore('leo', backend)];
    await ana.saveWork('ess', { html: 'A' });
    await ana.saveDraft('ess', 'Smith', 'A');
    expect(await leo.getWork('ess')).toBeNull();
    expect(await leo.listDrafts('ess')).toEqual([]);
    expect(await ana.listDrafts('ip')).toEqual([]);
    expect(await ana.getWork('ess')).toEqual({ html: 'A' });
  });

  it('mismo nombre reemplaza sin importar mayusculas, y el mas nuevo va primero', async () => {
    const store = createToolStore('ana', memory());
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1); await store.saveDraft('ip', 'Smith', 1);
    now.mockReturnValue(2); await store.saveDraft('ip', 'Lopez', 2);
    now.mockReturnValue(3); await store.saveDraft('ip', ' SMITH ', 3);
    expect((await store.listDrafts('ip')).map((d) => [d.name, d.data])).toEqual([['SMITH', 3], ['Lopez', 2]]);
    await store.deleteDraft('ip', 'smith');
    expect((await store.listDrafts('ip')).map((d) => d.name)).toEqual(['Lopez']);
  });

  it('sin almacenamiento avisa en vez de romper', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fail = async () => { throw new Error('QuotaExceeded'); };
    const store = createToolStore('ana', { get: fail, put: fail, remove: fail, list: fail });
    expect(await store.saveWork('ess', {})).toBe(false);
    expect(await store.saveDraft('ess', 'x', {})).toBe(false);
    expect(await store.getWork('ess')).toBeNull();
    expect(await store.listDrafts('ess')).toEqual([]);
  });
});

describe('projectOptions', () => {
  it('separa los propios, saca cerrados, repetidos y filas sin SO', () => {
    const rows = [
      { so: 2, name: 'Zeta:[2] Zeta', eng: 'Leo', status: 'Engineering' },
      { so: '1', name: 'Alfa', eng: ' ana ', status: 'Nesting' },
      { so: '1', name: 'Alfa otra vez', eng: 'Ana', status: 'Nesting' },
      { so: '3', name: 'Lista', eng: 'Ana', status: 'COMPLETED' },
      { so: '4', name: 'Caida', eng: 'Ana', status: 'Cancelled' },
      { so: '', name: 'Sin SO', eng: 'Ana' }, null,
    ];
    expect(projectOptions(rows, 'Ana')).toEqual({ mine: [{ so: '1', name: 'Alfa' }], others: [{ so: '2', name: 'Zeta' }] });
    expect(projectOptions(rows, '').mine).toEqual([]);
    expect(projectOptions(undefined, 'Ana')).toEqual({ mine: [], others: [] });
  });

  it('ESS lleva SO y nombre; IP solo el cliente', () => {
    const smith = { so: '12950', name: 'Smith' };
    expect(projectFill('ess', smith)).toBe('SO12950 Smith');
    expect(projectFill('ip', smith)).toBe('Smith');
    expect(jobName({ so: 'SO7', name: '' })).toBe('SO7');
  });
});
