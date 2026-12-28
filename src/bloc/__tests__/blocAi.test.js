import { describe, it, expect, vi } from 'vitest';
import { createAiBox } from '../blocAi';

const item = (projectKey, extra) => ({ action: { kind: 'milestone', projectKey, title: 'Confirmar medidas', due: '', ...extra } });
const ask = async (box, ...items) => {
  await box.ask('n', async () => ({ summary: '', items }));
  return box.get('n').items;
};
const add = (box, it) => box.add(it, async () => true, { key: it.action.projectKey });
const view = (items) => items.map((i) => [i.action.projectKey, i.state]);

describe('pedir de nuevo: que queda como Hecho', () => {
  it('la misma tarea en dos proyectos: solo la agregada vuelve como Hecho', async () => {
    const box = createAiBox();
    const [first] = await ask(box, item('100'), item('200'));
    await add(box, first);
    for (const order of [['100', '200'], ['200', '100']]) {
      const next = await ask(box, ...order.map((key) => item(key)));
      expect(view(next)).toEqual(order.map((key) => [key, key === '100' ? 'done' : undefined]));
      expect(new Set(next).size).toBe(2);
    }
  });

  it('cada propuesta vieja se usa una sola vez', async () => {
    const box = createAiBox();
    const [first] = await ask(box, item('100'));
    await add(box, first);
    const next = await ask(box, item('100'), item('100'), item('200'));
    expect(view(next)).toEqual([['100', 'done'], ['100', undefined], ['200', undefined]]);
    expect(new Set(next).size).toBe(3);
  });

  it('el emparejado exacto va primero, venga en el orden que venga', async () => {
    const box = createAiBox();
    const [first] = await ask(box, item('100'));
    await add(box, first);
    const next = await ask(box, item('200'), item('100'));
    expect(view(next)).toEqual([['200', undefined], ['100', 'done']]);
  });

  it('si la IA cambia el proyecto, la agregada sigue como Hecho', async () => {
    const box = createAiBox();
    const [first] = await ask(box, item('100'));
    await add(box, first);
    expect(await ask(box, item('200'))).toEqual([first]);
  });

  it('con una propuesta sin agregar para ese proyecto, no toma la de otro', async () => {
    const box = createAiBox();
    const [first] = await ask(box, item('100'), item('200'));
    await add(box, first);
    const next = await ask(box, item('200'), item('200'));
    expect(view(next)).toEqual([['200', undefined], ['200', undefined]]);
    expect(new Set(next).size).toBe(2);
  });
});

describe('el hito agregado se borro', () => {
  const add1 = (box, it) => box.add(it, async () => ['m1'], { key: '100' });

  it('sigue como Hecho mientras exista y se puede volver a agregar cuando no', async () => {
    const box = createAiBox();
    const [first] = await ask(box, item('100'));
    await add1(box, first);
    const exists = vi.fn(() => true);
    box.prune(exists);
    expect(exists).toHaveBeenCalledWith('100', 'm1');
    expect(first.state).toBe('done');
    box.prune(() => false);
    expect(first.state).toBeUndefined();
    const [again] = await ask(box, item('100'));
    expect(again.state).toBeUndefined();
    const write = vi.fn(async () => ['m2']);
    await box.add(again, write, { key: '100' });
    expect(write).toHaveBeenCalledTimes(1);
    expect(again.state).toBe('done');
  });

  it('tambien si la propuesta no estaba en la ultima respuesta', async () => {
    const box = createAiBox();
    const [first] = await ask(box, item('100'));
    await add1(box, first);
    await ask(box);
    box.prune(() => false);
    expect(view(await ask(box, item('100')))).toEqual([['100', undefined]]);
  });

  it('avisa solo si cambio algo, y no toca lo que se esta guardando', async () => {
    const box = createAiBox();
    const [first] = await ask(box, item('100'));
    const heard = vi.fn();
    let done;
    const adding = box.add(first, () => new Promise((resolve) => { done = resolve; }), { key: '100' });
    box.subscribe(heard);
    box.prune(() => false);
    expect(first.state).toBe('saving');
    expect(heard).not.toHaveBeenCalled();
    done(['m1']);
    await adding;
    expect(first.state).toBe('done');
  });
});
