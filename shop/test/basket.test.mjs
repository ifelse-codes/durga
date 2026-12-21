import test from 'node:test';
import assert from 'node:assert/strict';

function createStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    clear() {
      data.clear();
    }
  };
}

function installStorage(storage) {
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: storage,
    configurable: true,
    writable: true
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true
  });
}

let loadCount = 0;

async function loadBasket(storage = createStorage()) {
  installStorage(storage);
  const moduleUrl = new URL(`../js/basket.js?test=${loadCount++}`, import.meta.url);
  const basket = await import(moduleUrl.href);
  return { basket, storage };
}

test('adding an item updates the quantity and basket count', async () => {
  const { basket } = await loadBasket();
  basket.addToBasket('mug');
  basket.addToBasket('mug');
  assert.equal(basket.getBasketCount(), 2);
  assert.deepEqual(basket.getBasket().items, [{ productId: 'mug', quantity: 2 }]);
});

test('quantities can be increased, decreased and removed', async () => {
  const { basket } = await loadBasket();
  basket.addToBasket('bowl');
  basket.setBasketQuantity('bowl', 3);
  assert.equal(basket.getBasket().items[0].quantity, 3);
  basket.setBasketQuantity('bowl', 2);
  assert.equal(basket.getBasket().items[0].quantity, 2);
  basket.removeFromBasket('bowl');
  assert.equal(basket.getBasketCount(), 0);
  assert.deepEqual(basket.getBasket().items, []);
});

test('the basket is kept between page loads', async () => {
  const storage = createStorage();
  const first = await loadBasket(storage);
  first.basket.addToBasket('plate');
  const second = await loadBasket(storage);
  assert.equal(second.basket.getBasketCount(), 1);
  assert.deepEqual(second.basket.getBasket().items, [{ productId: 'plate', quantity: 1 }]);
});

test('a discount code can be stored and clearing empties the basket', async () => {
  const { basket } = await loadBasket();
  basket.addToBasket('egg-cup');
  basket.setBasketDiscount('FERN10');
  assert.equal(basket.getBasket().discountCode, 'FERN10');
  basket.clearBasket();
  assert.equal(basket.getBasketCount(), 0);
  assert.equal(basket.getBasket().discountCode, null);
});
