import { describe, it, expect } from 'vitest';
import { normalizeActions, normalizeMilestones, parseModelJson } from './blocActions.js';

const keys = ['100', '200'];
const ms = (extra) => ({ kind: 'milestone', projectKey: '100', title: 'Medir', due: '2026-12-30', ...extra });

describe('normalizeActions', () => {
  it('raw null o que no es lista da []', () => {
    expect(normalizeActions(null, keys)).toEqual([]);
    expect(normalizeActions({ actions: [] }, keys)).toEqual([]);
    expect(normalizeActions([null, 3, 'x'], keys)).toEqual([]);
  });

  it('descarta kinds desconocidos y acciones sin titulo', () => {
    const raw = [
      { kind: 'sms', title: 'no' },
      ms({ title: '  ' }),
      ms({ title: { a: 1 } }),
      { kind: 'event', start: '2026-12-30' },
      { kind: 'draft', to: 'a@b.com' },
      ms(),
    ];
    expect(normalizeActions(raw, keys)).toEqual([ms()]);
  });

  it("projectKey inexistente pasa a 'loose'", () => {
    const out = normalizeActions([ms({ projectKey: '999' }), ms({ projectKey: undefined })], keys);
    expect(out.map((a) => a.projectKey)).toEqual(['loose', 'loose']);
  });

  it.each(['2026-13-40', '2026-02-30', 'mañana', 20261230])("due %s pasa a ''", (due) => {
    expect(normalizeActions([ms({ due })], keys)[0].due).toBe('');
  });

  it('un evento con hora completa segundos y fin', () => {
    const [event] = normalizeActions([{ kind: 'event', title: 'Visita', start: '2026-12-30T15:00', end: '' }], keys);
    expect(event).toEqual({
      kind: 'event', title: 'Visita', start: '2026-12-30T15:00:00', end: '2026-12-30T16:00:00',
      allDay: false, location: '', description: '',
    });
  });

  it('un evento de todo el dia termina al dia siguiente, cruzando el año', () => {
    const [event] = normalizeActions([{ kind: 'event', title: 'Fin', start: '2026-12-31', end: '2026-12-31', allDay: true }], keys);
    expect(event).toMatchObject({ start: '2026-12-31', end: '2027-01-01', allDay: true });
  });

  it('descarta el evento sin fecha usable', () => {
    const raw = ['', '2026-13-01', '2026-12-30T25:00:00', 'jueves']
      .map((start) => ({ kind: 'event', title: 'x', start }));
    expect(normalizeActions(raw, keys)).toEqual([]);
  });

  it('el borrador deja "to" vacio si no es una direccion', () => {
    const [draft] = normalizeActions([{ kind: 'draft', to: 'Juan', subject: 'Hola', body: 'a\nb' }], keys);
    expect(draft).toEqual({ kind: 'draft', to: '', subject: 'Hola', body: 'a\nb' });
  });

  it('acota la cantidad y el largo', () => {
    const out = normalizeActions(Array.from({ length: 50 }, () => ms({ title: 'x'.repeat(999) })), keys);
    expect(out).toHaveLength(20);
    expect(out[0].title).toHaveLength(200);
  });
});

describe('normalizeMilestones', () => {
  it('fechas pasadas o invalidas quedan en vacio; sin titulo se descarta', () => {
    const raw = [
      { title: 'Ayer', due: '2026-12-25', why: 'x' },
      { title: 'Hoy', due: '2026-12-26' },
      { title: 'Mal', due: '2026-13-40' },
      { title: '', due: '2027-01-01' },
      null,
    ];
    expect(normalizeMilestones(raw, '2026-12-26')).toEqual([
      { title: 'Ayer', due: '', why: 'x' },
      { title: 'Hoy', due: '2026-12-26', why: '' },
      { title: 'Mal', due: '', why: '' },
    ]);
    expect(normalizeMilestones(undefined, '2026-12-26')).toEqual([]);
  });
});

describe('parseModelJson', () => {
  it('acepta JSON suelto, cercado o con texto alrededor', () => {
    expect(parseModelJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseModelJson('Claro:\n{"a":1}\nListo')).toEqual({ a: 1 });
  });

  it.each(['', 'no puedo', '{"actions":[{"kind":"mil', '[1,2]', '"x"'])('%j da null', (text) => {
    expect(parseModelJson(text)).toBeNull();
  });
});
