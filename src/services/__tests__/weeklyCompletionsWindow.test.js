import { describe, it, expect } from 'vitest';
import { calculateWeeklyCompletions } from '../kpiCalculator';

// Ocho proyectos, cada uno con su etapa de Ingenieria completada en una semana
// distinta y consecutiva. Asi `filledKeys` tiene 8 entradas y se puede mirar
// como se mueve la ventana sin depender del texto de las etiquetas, que
// cambia con el locale y la zona horaria.
//
// `estimated: false` a proposito: el grafico descarta las fechas fabricadas
// (ver calculateAutomaticStages), asi que una etapa estimada no contaria.
const LUNES_BASE = new Date(2026, 8, 7); // lunes 7-sep-2026

const semana = (n) => {
  const d = new Date(LUNES_BASE);
  d.setDate(d.getDate() + n * 7);
  return d.toISOString();
};

const etapa = (iso) => ({ completed: true, timestamp: iso, estimated: false });

const SEMANAS = 8;

const stages = {};
const proyectos = [];
for (let i = 0; i < SEMANAS; i++) {
  const so = `SO${i}`;
  // Indice 0 = Ingenieria. Los indices 4 (Nesting) y 5 (Install) quedan sin
  // completar, que es lo normal en un proyecto todavia en curso.
  stages[so] = [etapa(semana(i)), false, false, false, false, false];
  proyectos.push({ so });
}

const ventana = (weekCount, weekOffset) =>
  calculateWeeklyCompletions(stages, proyectos, weekCount, 'en', weekOffset);

describe('calculateWeeklyCompletions — ventana deslizable', () => {
  it('informa cuantas semanas hay en total para poder acotar las flechas', () => {
    expect(ventana(6, 0).totalWeeks).toBe(SEMANAS);
  });

  it('sin offset muestra las ultimas semanas, igual que antes', () => {
    const r = ventana(6, 0);
    expect(r.labels).toHaveLength(6);
  });

  it('un offset de 1 corre la ventana exactamente una semana hacia atras', () => {
    const base = ventana(6, 0);
    const atras = ventana(6, 1);
    expect(atras.labels).toHaveLength(6);
    // La ultima semana de la vista corrida es la anteultima de la vista base:
    // se solapan 5 de 6, que es lo que hace que el ojo siga el movimiento.
    expect(atras.labels[5]).toBe(base.labels[4]);
    expect(atras.labels[0]).not.toBe(base.labels[0]);
  });

  it('retrocede hasta el principio del historial y no mas', () => {
    // Con 8 semanas y ventana de 6, el offset maximo util es 2.
    const tope = ventana(6, 2);
    expect(tope.labels).toHaveLength(6);
    const primera = ventana(6, 0).labels;
    expect(tope.labels[5]).toBe(primera[3]);
  });

  it('un offset mayor al historial no devuelve basura ni se pasa del borde', () => {
    // La vista acota el offset, pero el calculo no puede confiar en eso: un
    // refresco que achique el historial puede dejar un offset viejo colgado.
    const r = ventana(6, 99);
    expect(Array.isArray(r.labels)).toBe(true);
    expect(r.labels.length).toBeGreaterThan(0);
    expect(r.datasets.every(d => d.data.length === r.labels.length)).toBe(true);
  });

  it('un offset negativo se trata como cero', () => {
    expect(ventana(6, -3).labels).toEqual(ventana(6, 0).labels);
  });

  it('sin historial no explota', () => {
    const vacio = calculateWeeklyCompletions({}, [], 6, 'en', 4);
    expect(vacio.labels).toEqual([]);
    expect(vacio.totalWeeks).toBe(0);
  });

  it('las tres series siempre tienen el mismo largo que el eje', () => {
    for (const off of [0, 1, 2, 5]) {
      const r = ventana(6, off);
      for (const d of r.datasets) {
        expect(d.data).toHaveLength(r.labels.length);
      }
    }
  });
});
