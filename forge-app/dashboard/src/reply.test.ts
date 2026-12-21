import { describe, expect, it } from 'vitest';
import { checkReply, errorToMessage, isErrReply, isOkReply } from './reply.ts';

describe('isOkReply', () => {
  it('accepts a well-formed success reply', () => {
    expect(isOkReply({ ok: true, data: { n: 1 } })).toBe(true);
  });
  it('rejects replies without data', () => {
    expect(isOkReply({ ok: true })).toBe(false);
    expect(isOkReply({ ok: true, data: undefined })).toBe(false);
    expect(isOkReply(null)).toBe(false);
    expect(isOkReply('x')).toBe(false);
  });
});

describe('isErrReply', () => {
  it('accepts a well-formed error reply', () => {
    expect(isErrReply({ ok: false, error: { code: 'x', message: 'm' } })).toBe(true);
  });
  it('rejects malformed errors', () => {
    expect(isErrReply({ ok: false, error: { code: 'x' } })).toBe(false);
    expect(isErrReply({ ok: false, error: { message: 'm' } })).toBe(false);
    expect(isErrReply({ ok: false })).toBe(false);
  });
});

describe('checkReply', () => {
  it('passes a success through', () => {
    expect(checkReply({ ok: true, data: 5 })).toEqual({ ok: true, data: 5 });
  });
  it('passes an error through', () => {
    expect(checkReply({ ok: false, error: { code: 'nope', message: 'bad' } }))
      .toEqual({ ok: false, error: { code: 'nope', message: 'bad' } });
  });
  it('turns a malformed reply into a plain error', () => {
    const out = checkReply({ ok: true });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error.code).toBe('bad_reply');
  });
});

describe('errorToMessage', () => {
  it('uses the error message or falls back to a plain string', () => {
    expect(errorToMessage(new Error('boom'))).toBe('boom');
    expect(errorToMessage('a string')).toBe('a string');
    expect(errorToMessage(42)).toBe('Something went wrong.');
  });
});
