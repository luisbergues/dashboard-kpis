import { createHash } from 'node:crypto';
import { describe, it, expect, afterEach } from 'vitest';
import { JSDOM, VirtualConsole } from 'jsdom';
import { GENERATORS, SANDBOX, isTemplate, loadTemplate, withBridge } from '../templateFrame';

let dom;
afterEach(() => dom?.window.close());

// Abre la hoja como en la app. Sin iframe, window.parent es la misma ventana: los
// mensajes del puente llegan ahí.
async function open(html) {
  dom = new JSDOM(withBridge(html), { runScripts: 'dangerously', virtualConsole: new VirtualConsole() });
  const { window } = dom;
  const messages = [];
  window.addEventListener('message', (e) => messages.push(e.data));
  const wait = async (type) => {
    for (let i = 0; i < 100; i++) {
      const found = messages.findLast((m) => m.type === type);
      if (found) return found;
      await new Promise((r) => { setTimeout(r, 20); });
    }
    throw new Error(`no llego "${type}"`);
  };
  await wait('ready');
  return { window, doc: window.document, messages, wait };
}

const type = (window, el, value) => {
  el.value = value;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
};

describe('plantillas', () => {
  // Si una plantilla cambia a propósito hay que actualizar la huella, y cambiarla
  // también en JL Engineering Check mientras los dos programas convivan.
  it.each([
    ['ess', '4e2c8bf89bcae927368d77d782a7f278a2fe656db5c4c6ffb69257e09957634c'], ['ip', '877abf5c639a191e3399f04bf538773dc280a2ec6efb144c7afce8f7df5c21f2'],
  ])('%s es la copia exacta de la original', async (kind, expected) => {
    const html = (await loadTemplate(kind)).replace(/\r\n/g, '\n');
    expect(createHash('sha256').update(html).digest('hex')).toBe(expected);
  });

  it('cada herramienta reconoce solo lo suyo', async () => {
    const [ess, ip] = [await loadTemplate('ess'), await loadTemplate('ip')];
    expect([isTemplate('ess', ess), isTemplate('ip', ip)]).toEqual([true, true]);
    expect([isTemplate('ess', ip), isTemplate('ip', ess), isTemplate('ess', '<p>hola</p>')]).toEqual([false, false, false]);
  });

  it('la hoja no comparte origen con la app', () => {
    expect(SANDBOX).not.toContain('allow-same-origin');
  });
});

describe('puente con la hoja', () => {
  it.each(['ess', 'ip'])('%s: abrirla no cuenta como cambio y escribir si', async (kind) => {
    const { window, doc, messages, wait } = await open(await loadTemplate(kind));
    await new Promise((r) => { setTimeout(r, 300); });
    expect(messages.filter((m) => m.type === 'change')).toEqual([]);

    type(window, doc.getElementById(GENERATORS[kind].field), 'SO12950 "Smith" & Co');
    const { html } = await wait('change');
    expect(html).not.toContain('postMessage');
    expect(isTemplate(kind, html)).toBe(true);

    // Lo guardado se vuelve a abrir igual.
    dom.window.close();
    const again = await open(html);
    expect(again.doc.getElementById(GENERATORS[kind].field).value).toBe('SO12950 "Smith" & Co');
  });

  it('ip: conserva casillas, textos largos y listas', async () => {
    const { window, doc, wait } = await open(await loadTemplate('ip'));
    doc.getElementById('isPlural').checked = !doc.getElementById('isPlural').defaultChecked;
    const designer = doc.getElementById('designerSelect');
    designer.selectedIndex = 3;
    type(window, doc.getElementById('clientAddressInput'), 'Calle 1\nPiso 2');
    const { html } = await wait('change');
    const expected = [doc.getElementById('isPlural').checked, designer.value];
    dom.window.close();

    const again = await open(html);
    expect(again.doc.getElementById('clientAddressInput').value).toBe('Calle 1\nPiso 2');
    expect([again.doc.getElementById('isPlural').checked, again.doc.getElementById('designerSelect').value]).toEqual(expected);
  });

  it('un boton de la hoja que agrega filas tambien avisa', async () => {
    const { doc, window, wait } = await open(await loadTemplate('ip'));
    window.addRoom();
    const { html } = await wait('change');
    expect(html.length).toBeGreaterThan(0);
    expect(doc.documentElement.outerHTML).not.toContain('postMessage');
  });

  it('avisa la descarga, y el archivo bajado no lleva el puente', async () => {
    const { window, wait } = await open(await loadTemplate('ess'));
    let saved = null;
    window.Blob = function Blob(parts) { [saved] = parts; };
    window.URL.createObjectURL = () => 'blob:x';
    window.URL.revokeObjectURL = () => {};
    window.downloadFilledHTML();
    await wait('downloaded');
    expect(saved).toContain('<!DOCTYPE html>');
    expect(saved).not.toContain('postMessage');
  });
});
