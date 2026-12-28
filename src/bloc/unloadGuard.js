// La pregunta del navegador antes de cerrar o recargar. El listener existe solo
// mientras haya algo que perder: tenerlo siempre molesta y le impide al
// navegador guardar la página para volver atrás.
import { useEffect } from 'react';

const holds = new Set();

const ask = (event) => {
  event.preventDefault();
  // Los navegadores viejos miran esto y no preventDefault.
  event.returnValue = '';
};

/** Retiene el cierre hasta que se llame a la función que devuelve. */
export function holdUnload() {
  const hold = {};
  if (holds.size === 0) window.addEventListener('beforeunload', ask);
  holds.add(hold);
  return () => {
    if (holds.delete(hold) && holds.size === 0) window.removeEventListener('beforeunload', ask);
  };
}

export function useUnloadHold(active) {
  useEffect(() => (active ? holdUnload() : undefined), [active]);
}
