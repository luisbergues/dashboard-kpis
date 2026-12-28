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

  // Las escrituras van por ruta: sin esto, un guardado encolado sin conexion o
  // tardio volveria a crear, a medias, algo borrado en otro equipo.
  it.each([
    ['notas', (b) => b.notes.$id, ['createdAt', 'title', 'body', 'updated']],
    ['tareas sueltas', (b) => b.loose.$id, ['title', 'createdAt']],
    ['hitos de proyecto', (b) => b.projects.$key.milestones.$id, ['title', 'createdAt']],
  ])('%s: lo que quede tiene que estar completo', (_, node, required) => {
    const rule = node(rules.bloc.$uid)?.['.validate'];
    expect(rule).toBe(`newData.hasChildren([${required.map((f) => `'${f}'`).join(', ')}])`);
  });

  // Un renombre encolado sin conexion no puede recrear una subtarea borrada.
  it.each([
    ['tareas sueltas', (b) => b.loose.$id],
    ['hitos de proyecto', (b) => b.projects.$key.milestones.$id],
  ])('subtareas de %s: tienen que quedar completas', (_, node) => {
    expect(node(rules.bloc.$uid).subs?.$subId?.['.validate']).toBe("newData.hasChildren(['title', 'createdAt'])");
  });

  it('el nodo raiz no da acceso: nadie puede listar ni pisar los blocs ajenos', () => {
    // En RTDB un permiso de arriba cascada hacia abajo y no se puede revocar.
    expect(rules.bloc['.read']).toBeUndefined();
    expect(rules.bloc['.write']).toBeUndefined();
    expect(Object.keys(rules.bloc)).toEqual(['$uid']);
  });
});
