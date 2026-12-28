import { describe, it, expect } from 'vitest';
import { calendarUrl, gmailUrl } from '../blocLinks';

const zone = 'America/Argentina/Buenos_Aires';

describe('calendarUrl', () => {
  it('evento con hora: plantilla, fechas y zona', () => {
    const url = new URL(calendarUrl({
      title: 'Visita & medida', start: '2026-12-30T15:00:00', end: '2026-12-30T16:00:00',
      allDay: false, location: 'Calle 1', description: 'a\nb',
    }, zone));
    expect(url.host).toBe('calendar.google.com');
    expect(url.searchParams.get('action')).toBe('TEMPLATE');
    expect(url.searchParams.get('text')).toBe('Visita & medida');
    expect(url.searchParams.get('dates')).toBe('20261230T150000/20261230T160000');
    expect(url.searchParams.get('ctz')).toBe(zone);
    expect(url.searchParams.get('location')).toBe('Calle 1');
    expect(url.searchParams.get('details')).toBe('a\nb');
  });

  it('todo el dia: fechas sin hora', () => {
    const url = new URL(calendarUrl({ title: 'Fin', start: '2026-12-31', end: '2027-01-01', allDay: true }, zone));
    expect(url.searchParams.get('dates')).toBe('20261231/20270101');
    expect(url.searchParams.has('ctz')).toBe(false);
  });
});

describe('gmailUrl', () => {
  it('&, tildes y saltos de linea sobreviven', () => {
    const draft = { to: 'a@b.com', subject: 'Diseño & medición', body: 'Hola,\n¿Cómo va? a+b=c #1' };
    const url = new URL(gmailUrl(draft));
    expect(url.host).toBe('mail.google.com');
    expect(url.searchParams.get('view')).toBe('cm');
    expect(url.searchParams.get('to')).toBe(draft.to);
    expect(url.searchParams.get('su')).toBe(draft.subject);
    expect(url.searchParams.get('body')).toBe(draft.body);
  });
});
