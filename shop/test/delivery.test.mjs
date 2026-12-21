import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryFee, DELIVERY_FEE, FREE_DELIVERY_THRESHOLD } from '../js/delivery.js';

test('an empty basket has no delivery charge', () => {
  assert.equal(deliveryFee(0), 0);
});

test('smaller orders are charged the standard delivery fee', () => {
  assert.equal(deliveryFee(2500), DELIVERY_FEE);
  assert.equal(deliveryFee(1500), 395);
});

test('larger orders are delivered free', () => {
  assert.equal(FREE_DELIVERY_THRESHOLD, 4000);
  assert.equal(deliveryFee(6000), 0);
});
