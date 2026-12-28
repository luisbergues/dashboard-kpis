// Portado de tests/no-bore.test.js de JL Engineering Check: mismos resultados.
import { describe, it, expect } from 'vitest';
import { noHoleRanges, drilledHoles, distributeHoles, panelIn } from '../noBore';
import { formatInches } from '../fractions';

const fmt = (ranges) => ranges.map((r) => [formatInches(r.top), formatInches(r.bot)]);

describe('No-Bore (rangos No Holes del KCD)', () => {
  it('la altura del panel sale del sistema de 32 mm', () => {
    expect(formatInches(panelIn(76))).toBe('95 1/4"');
  });

  it('un fijo: arriba hasta el agujero, abajo desde el agujero − 1" hasta el piso', () => {
    expect(fmt(noHoleRanges([{ index: 40, type: 'fixed' }], 76))).toEqual([['94 1/4"', '49 15/16"'], ['48 15/16"', '0"']]);
  });

  it('ajustable con agujeros extra: el bloque contiguo cuenta entero', () => {
    const shelves = [{ index: 40, type: 'adjustable', holesUp: 2, holesDown: 1 }];
    expect(drilledHoles(shelves, 76)).toEqual([39, 40, 41, 42]);
    const ranges = noHoleRanges(shelves, 76);
    expect(formatInches(ranges[0].bot)).toBe(formatInches((20 + 41 * 32) / 25.4));
    expect(formatInches(ranges[1].top)).toBe(formatInches((20 + 38 * 32) / 25.4 - 1));
  });

  it('sin hueco valido no hay rango (agujero en el tope del panel)', () => {
    expect(noHoleRanges([{ index: 76, type: 'fixed' }], 76)).toHaveLength(1);
  });

  it('distribuidor: iguales entre inicio y fin, sin repetir', () => {
    expect(distributeHoles(10, 70, 2, 76)).toEqual([30, 50]);
    expect(distributeHoles(70, 10, 2, 76)).toEqual([30, 50]);
  });
});
