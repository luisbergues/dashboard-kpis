// Plantillas de ingeniería (copias exactas) y cómo se muestran aisladas.
import bridge from './templateBridge.js?raw';

export const GENERATORS = {
  ess: { label: 'ESS', field: 'jobNameInput', minWidth: 890, load: () => import('./templates/ESS.html?raw') },
  ip: { label: 'IP', field: 'clientNameInput', minWidth: 1240, load: () => import('./templates/IP.html?raw') },
};

// Sin allow-same-origin a propósito: un .html abierto desde un archivo ejecuta sus
// scripts, y con el origen de la app podría leer la sesión de Firebase.
export const SANDBOX = 'allow-scripts allow-modals allow-downloads';

export const loadTemplate = async (kind) => (await GENERATORS[kind].load()).default;

// El reemplazo va como función: en un string, `$&` del puente tendría significado.
export function withBridge(html) {
  const script = `<script>${bridge}</script>`;
  return /<head[^>]*>/i.test(html)
    ? html.replace(/<head[^>]*>/i, (head) => head + script)
    : script + html;
}

// Un ESS abierto en IP (o cualquier otra página) se mostraría sin sentido.
export const isTemplate = (kind, html) => (
  html.includes(`id="${GENERATORS[kind].field}"`) && html.includes('downloadFilledHTML')
);
