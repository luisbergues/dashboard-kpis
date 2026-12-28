// Medidas del dibujo que comparten el panel y el tablero de No-Bore.
import { useLayoutEffect, useRef, useState } from 'react';

export const PAD = 14; // px arriba y abajo del primer y el último agujero
export const MIN_ZOOM = 4; // px por agujero (32 mm)
export const MAX_ZOOM = 40;

export const holeKind = (shelf, drilled) => {
  if (shelf) return shelf.type === 'fixed' ? 'fix' : 'adj';
  return drilled ? 'extra' : '';
};

/** Escala que hace entrar el panel en el alto de `ref`; se recalcula si cambia de tamaño. */
export function useFitZoom(ref, fit) {
  const [height, setHeight] = useState(0);
  const measure = useRef(null);
  useLayoutEffect(() => {
    measure.current = () => setHeight(ref.current?.clientHeight || 0);
    measure.current();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => measure.current());
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return fit(height);
}
