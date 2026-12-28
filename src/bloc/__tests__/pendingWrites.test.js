// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SLOW_MS, trackWrite, writeStatus, subscribeWrites } from '../pendingWrites';
import { holdUnload } from '../unloadGuard';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = () => vi.advanceTimersByTimeAsync(0);
// true si el navegador preguntaría antes de cerrar.
const asks = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('escrituras en vuelo', () => {
  it('pasa de en vuelo a demorada y vuelve a nada al confirmarse, por usuario', async () => {
    const write = deferred();
    const seen = vi.fn();
    const off = subscribeWrites(seen);
    trackWrite('w1', write.promise);
    expect(writeStatus('w1')).toBe('pending');
    expect(writeStatus('w2')).toBe('none');
    await vi.advanceTimersByTimeAsync(SLOW_MS - 1);
    expect(writeStatus('w1')).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(writeStatus('w1')).toBe('slow');
    write.resolve();
    await flush();
    expect(writeStatus('w1')).toBe('none');
    expect(seen).toHaveBeenCalledTimes(3);
    off();
  });

  it('pregunta antes de cerrar hasta que se resuelve la ultima, salga bien o mal', async () => {
    const a = deferred();
    const b = deferred();
    expect(asks()).toBe(false);
    trackWrite('w3', a.promise);
    trackWrite('w3', b.promise);
    a.resolve();
    await flush();
    expect(asks()).toBe(true);
    b.reject(new Error('no'));
    await flush();
    expect(asks()).toBe(false);
    expect(writeStatus('w3')).toBe('none');
  });
});

describe('holdUnload', () => {
  it('escucha solo mientras alguien retiene; soltar dos veces no suelta a otro', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const first = holdUnload();
    const second = holdUnload();
    expect(add.mock.calls.filter(([type]) => type === 'beforeunload')).toHaveLength(1);
    first();
    first();
    expect(asks()).toBe(true);
    second();
    expect(asks()).toBe(false);
    expect(remove.mock.calls.filter(([type]) => type === 'beforeunload')).toHaveLength(1);
    vi.restoreAllMocks();
  });
});
