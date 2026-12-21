import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePostcode } from '../js/postcode.js';

test('a standard postcode is accepted', () => {
  const result = validatePostcode('BA1 1AA');
  assert.equal(result.valid, true);
  assert.equal(result.postcode, 'BA1 1AA');
  assert.equal(result.message, '');
});

test('other valid postcode shapes are accepted', () => {
  assert.equal(validatePostcode('SW1A 1AA').valid, true);
  assert.equal(validatePostcode('M1 1AE').valid, true);
});

test('an invalid postcode is refused with a clear message', () => {
  const result = validatePostcode('12345');
  assert.equal(result.valid, false);
  assert.equal(result.message, 'Enter a valid postcode');
});
