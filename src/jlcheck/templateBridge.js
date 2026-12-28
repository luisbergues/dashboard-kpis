/* Corre DENTRO de la hoja (ESS / IP), inyectado como texto por templateFrame.js.
   La hoja está aislada: no ve la app y la app no la ve. Este puente es lo único
   que cruza, siempre por mensajes. No usa imports: se lee con ?raw. */
(function () {
  // Afuera del documento: "Save & Download" baja el HTML entero y no lo tiene que incluir.
  document.currentScript.remove();
  var last = '';
  var timer = 0;

  function post(message) { window.parent.postMessage(message, '*'); }

  // Lo mismo que hace downloadFilledHTML() de las plantillas (los valores pasan a
  // atributos), pero sobre una copia: tocar la hoja en uso mueve el cursor.
  function serialize() {
    var root = document.documentElement;
    var copy = root.cloneNode(true);
    function each(selector, apply) {
      var live = root.querySelectorAll(selector);
      copy.querySelectorAll(selector).forEach(function (node, i) { apply(node, live[i]); });
    }
    function flag(node, name, on) { if (on) node.setAttribute(name, name); else node.removeAttribute(name); }
    each('input', function (node, live) {
      if (live.type === 'checkbox' || live.type === 'radio') flag(node, 'checked', live.checked);
      else node.setAttribute('value', live.value);
    });
    each('textarea', function (node, live) { node.textContent = live.value; });
    each('option', function (node, live) { flag(node, 'selected', live.selected); });
    return '<!DOCTYPE html>\n' + copy.outerHTML;
  }

  function send() {
    clearTimeout(timer);
    timer = 0;
    var html = serialize();
    if (html === last) return;
    last = html;
    post({ type: 'change', html: html });
  }
  function schedule() { if (!timer) timer = setTimeout(send, 150); }

  function start() {
    last = serialize();
    // Los botones de la hoja agregan y sacan filas sin emitir `input`.
    new MutationObserver(schedule).observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true,
    });
    document.addEventListener('input', schedule, true);
    document.addEventListener('change', schedule, true);
    // Al tocar algo de la app la hoja pierde el foco: se manda ya, por si se va a desmontar.
    window.addEventListener('blur', send);

    var download = window.downloadFilledHTML;
    if (typeof download === 'function') {
      window.downloadFilledHTML = function () {
        var result = download.apply(this, arguments);
        send();
        post({ type: 'downloaded' });
        return result;
      };
    }
    post({ type: 'ready' });
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent || !event.data) return;
    if (event.data.type === 'print') window.print();
    if (event.data.type === 'fill') {
      var field = document.getElementById(event.data.id);
      var empty = Boolean(field) && !field.value.trim();
      if (empty) {
        field.value = event.data.value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        send();
      }
      post({ type: 'filled', ok: empty });
    }
  });

  // El setTimeout espera al window.onload de la plantilla, que arma las listas.
  window.addEventListener('load', function () { setTimeout(start, 0); });
}());
