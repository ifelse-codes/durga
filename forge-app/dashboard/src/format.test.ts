import { describe, expect, it } from 'vitest';
import { elapsed, formatMoney, formatMinutes, formatSeconds, formatTime, formatTokens } from './format.ts';

describe('formatMoney', () => {
  it('formats US dollars to two places', () => {
    expect(formatMoney(0)).toBe('$0.00');
    expect(formatMoney(12.5)).toBe('$12.50');
    expect(formatMoney(1234.567)).toBe('$1,234.57');
  });
});

describe('formatTime', () => {
  it('passes an already-formatted HH:MM through', () => {
    expect(formatTime('14:02')).toBe('14:02');
  });
  it('renders a local clock time for a valid instant', () => {
    expect(formatTime('2026-12-20T14:02:00Z')).toMatch(/^\d{1,2}:\d{2}$/);
  });
  it('says Not yet for a missing time', () => {
    expect(formatTime(null)).toBe('Not yet');
    expect(formatTime(undefined)).toBe('Not yet');
  });
});

describe('formatSeconds', () => {
  it('formats short durations', () => {
    expect(formatSeconds(45)).toBe('45s');
    expect(formatSeconds(80)).toBe('1m 20s');
    expect(formatSeconds(-1)).toBe('Not yet');
  });
});

describe('formatMinutes', () => {
  it('formats minutes and hours', () => {
    expect(formatMinutes(3)).toBe('3m');
    expect(formatMinutes(65)).toBe('1h 5m');
  });
});

describe('formatTokens', () => {
  it('uses compact notation', () => {
    expect(formatTokens(12400)).toBe('12.4K');
  });
});

describe('elapsed', () => {
  it('measures the wall time between instants', () => {
    expect(elapsed('2026-12-20T10:00:00Z', '2026-12-20T10:30:00Z')).toBe('30m');
  });
  it('says Not yet without a start', () => {
    expect(elapsed(null, null)).toBe('Not yet');
  });
});
