import test from 'node:test';
import assert from 'node:assert/strict';
import { products } from '../js/products.js';
import { searchProducts } from '../js/search.js';

test('an empty search returns the whole collection', () => {
  assert.equal(searchProducts(products, '').length, 9);
  assert.equal(searchProducts(products, '   ').length, 9);
});

test('searching by product name finds matching pieces', () => {
  const bowls = searchProducts(products, 'Bowl');
  assert.deepEqual(bowls.map((product) => product.id), ['bowl']);
  const teapots = searchProducts(products, 'Teapot');
  assert.deepEqual(teapots.map((product) => product.id), ['teapot']);
});

test('searching by category finds matching pieces', () => {
  const planters = searchProducts(products, 'Planter');
  assert.deepEqual(planters.map((product) => product.id), ['planter']);
});

test('a search with no matches returns an empty list', () => {
  assert.deepEqual(searchProducts(products, 'glassware'), []);
});
