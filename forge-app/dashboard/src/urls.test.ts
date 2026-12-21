import { describe, expect, it } from 'vitest';
import { isSafeUrl, linkHost } from './urls.ts';

describe('isSafeUrl', () => {
  it('accepts only https URLs', () => {
    expect(isSafeUrl('https://example.com/a')).toBe(true);
    expect(isSafeUrl('https://bitbucket.org/x')).toBe(true);
  });
  it('refuses non-https and hostile schemes', () => {
    expect(isSafeUrl('http://example.com')).toBe(false);
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('data:text/html,hi')).toBe(false);
    expect(isSafeUrl('ftp://example.com')).toBe(false);
    expect(isSafeUrl('file:///etc/passwd')).toBe(false);
  });
  it('refuses empty and missing values', () => {
    expect(isSafeUrl('')).toBe(false);
    expect(isSafeUrl(null)).toBe(false);
    expect(isSafeUrl(undefined)).toBe(false);
  });
});

describe('linkHost', () => {
  it('returns the host of a safe URL', () => {
    expect(linkHost('https://a.b.com/path')).toBe('a.b.com');
  });
  it('says Not yet for an unsafe URL', () => {
    expect(linkHost('http://a.b.com')).toBe('Not yet');
  });
});
