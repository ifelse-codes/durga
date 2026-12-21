import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney } from '../js/format.js';

test('formats pounds and pence with two decimal places', () => {
  assert.equal(formatMoney(0), '£0.00');
  assert.equal(formatMoney(5), '£0.05');
  assert.equal(formatMoney(395), '£3.95');
  assert.equal(formatMoney(4000), '£40.00');
});

test('formats larger amounts and negative adjustments', () => {
  assert.equal(formatMoney(12345), '£123.45');
  assert.equal(formatMoney(-400), '-£4.00');
});
