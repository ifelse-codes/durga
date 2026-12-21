import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDiscount, discountAmount } from '../js/discount.js';

test('the studio discount code gives ten percent off', () => {
  const result = applyDiscount('FERN10');
  assert.equal(result.valid, true);
  assert.equal(result.percent, 10);
  assert.equal(result.code, 'FERN10');
  assert.match(result.message, /10%/);
});

test('an unknown discount code is refused', () => {
  const result = applyDiscount('NOTACODE');
  assert.equal(result.valid, false);
  assert.equal(result.percent, 0);
  assert.equal(result.message, 'Enter a valid discount code.');
});

test('discount amounts are rounded to whole pence', () => {
  assert.equal(discountAmount(2500, 10), 250);
  assert.equal(discountAmount(0, 10), 0);
  assert.equal(discountAmount(1999, 10), 200);
});
