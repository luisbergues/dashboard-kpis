import { describe, it, expect, vi } from 'vitest';
import { rejectLargeBody } from './bodyLimit.js';

const mockRes = () => {
  const res = { status: vi.fn(() => res), json: vi.fn(() => res) };
  return res;
};

describe('rejectLargeBody', () => {
  it('corta con 413 si el Content-Length supera el tope', () => {
    const res = mockRes();
    expect(rejectLargeBody({ headers: { 'content-length': '5000' } }, res, 1000)).toBe(true);
    expect(res.status).toHaveBeenCalledWith(413);
  });

  it('sin Content-Length mide el body parseado', () => {
    const res = mockRes();
    expect(rejectLargeBody({ headers: {}, body: { text: 'x'.repeat(2000) } }, res, 1000)).toBe(true);
    expect(rejectLargeBody({ headers: {}, body: { text: 'hola' } }, mockRes(), 1000)).toBe(false);
  });
});
