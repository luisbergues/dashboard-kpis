import { describe, it, expect } from 'vitest';
import { urgency } from '../blocModel';

// Aparte a propósito: urgency la escribe Luis y este archivo queda en rojo hasta entonces.
describe('urgency', () => {
  it.each([
    [null, 'none'],
    [-1, 'hot'],
    [7, 'hot'],
    [8, 'warm'],
    [21, 'warm'],
    [22, 'ok'],
  ])('%s -> %s', (days, expected) => {
    expect(urgency(days)).toBe(expected);
  });
});
