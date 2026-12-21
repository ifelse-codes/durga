import test from 'node:test';
import assert from 'node:assert/strict';
import { products, getProduct } from '../js/products.js';

test('the shop lists nine products with unique ids', () => {
  assert.equal(products.length, 9);
  const ids = new Set(products.map((product) => product.id));
  assert.equal(ids.size, 9);
});

test('product prices are whole pence and stock is a whole number', () => {
  for (const product of products) {
    assert.equal(Number.isInteger(product.price), true);
    assert.equal(product.price > 0, true);
    assert.equal(Number.isInteger(product.stock), true);
    assert.equal(product.stock >= 0, true);
    assert.match(product.image, /^\.\/assets\/[a-z-]+\.svg$/);
    assert.equal(product.description.length > 20, true);
  }
});

test('getProduct returns a product by id and null when unknown', () => {
  assert.equal(getProduct('mug').name, 'Fernhill Mug');
  assert.equal(getProduct('missing-piece'), null);
});
