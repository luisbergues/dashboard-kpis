import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const rules = JSON.parse(readFileSync('database.rules.json', 'utf8')).rules;

describe('reglas de bloc', () => {
  it.each(['.read', '.write'])('bloc.$uid %s: solo el dueño, aprobado y no diseñador', (op) => {
    const rule = rules.bloc.$uid[op];
    expect(rule).toContain('auth != null');
    expect(rule).toContain('auth.uid === $uid');
    expect(rule).toContain("child('status').val() === 'approved'");
    expect(rule).toContain("child('role').val() !== 'designer'");
    // Todo con &&: un || abriria el bloc a alguien mas que su dueño.
    expect(rule).not.toContain('||');
  });

  it('el nodo raiz no da acceso: nadie puede listar ni pisar los blocs ajenos', () => {
    // En RTDB un permiso de arriba cascada hacia abajo y no se puede revocar.
    expect(rules.bloc['.read']).toBeUndefined();
    expect(rules.bloc['.write']).toBeUndefined();
    expect(Object.keys(rules.bloc)).toEqual(['$uid']);
  });
});
