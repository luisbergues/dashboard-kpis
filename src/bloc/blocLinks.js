// Links a Calendar y Gmail con todo precargado. Nada se crea ni se envía hasta
// que el usuario lo termina en Google.
const compact = (value) => value.replace(/[-:]/g, '');

// `event` ya viene normalizado por el servidor: fechas locales y fin posterior
// al inicio. Con hora hace falta la zona para que no se lea como UTC.
export function calendarUrl(event, timeZone) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${compact(event.start)}/${compact(event.end)}`,
  });
  if (!event.allDay && timeZone) params.set('ctz', timeZone);
  if (event.location) params.set('location', event.location);
  if (event.description) params.set('details', event.description);
  return `https://calendar.google.com/calendar/render?${params}`;
}

export function gmailUrl(draft) {
  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: draft.to || '',
    su: draft.subject || '',
    body: draft.body || '',
  });
  return `https://mail.google.com/mail/?${params}`;
}
