import { describe, it, expect } from 'vitest';
import { getAssignableEngineers } from '../assignableEngineers';

describe('getAssignableEngineers', () => {
  it('solo aprobados con rol de ingenieria, ordenados y sin repetidos', () => {
    const users = {
      a: { designerName: 'Luis', role: 'engineer-admin', status: 'approved' },
      b: { designerName: 'Andres', role: 'engineer', status: 'approved' },
      c: { designerName: 'Julieta', role: 'engineer_nester', status: 'approved' },
      d: { designerName: 'Joaquin', role: 'engineer', status: 'rejected' },
      e: { designerName: 'Santiago', role: 'engineer', status: 'pending' },
      f: { designerName: 'Melissa Barker', role: 'designer', status: 'approved' },
      g: { designerName: 'Admin Office', role: 'administrative', status: 'approved' },
      h: { designerName: ' Andres ', role: 'engineer', status: 'approved' },
      i: { role: 'engineer', status: 'approved' },
    };
    expect(getAssignableEngineers(users)).toEqual(['Andres', 'Julieta', 'Luis']);
  });

  it('tolera un nodo vacio', () => {
    expect(getAssignableEngineers(null)).toEqual([]);
  });
});
