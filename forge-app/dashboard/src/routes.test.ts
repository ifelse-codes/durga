import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentRoute } from './routes.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('routes', () => {
  it('parses #/recorded to the recorded page', () => {
    vi.stubGlobal('window', { location: { hash: '#/recorded' } });
    expect(currentRoute()).toEqual({ page: 'recorded', id: null });
  });
});
