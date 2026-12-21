export const BASKET_STORAGE_KEY = 'fernhill.basket';

function emptyBasket() {
  return { items: [], discountCode: null };
}

function getStorage() {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage;
  } catch (error) {
    return null;
  }
}

function normaliseItem(item) {
  if (!item || typeof item.productId !== 'string') return null;
  const quantity = Number(item.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) return null;
  return { productId: item.productId, quantity };
}

function normaliseBasket(value) {
  if (!value || typeof value !== 'object') return emptyBasket();
  const items = Array.isArray(value.items)
    ? value.items.map(normaliseItem).filter((item) => item !== null)
    : [];
  const discountCode = typeof value.discountCode === 'string' && value.discountCode
    ? value.discountCode
    : null;
  return { items, discountCode };
}

function readStoredBasket() {
  const storage = getStorage();
  if (!storage) return emptyBasket();
  try {
    const raw = storage.getItem(BASKET_STORAGE_KEY);
    if (!raw) return emptyBasket();
    return normaliseBasket(JSON.parse(raw));
  } catch (error) {
    return emptyBasket();
  }
}

function writeStoredBasket(basket) {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(BASKET_STORAGE_KEY, JSON.stringify(basket));
  } catch (error) {
    return;
  }
}

let state = null;

function currentBasket() {
  if (state === null) {
    state = readStoredBasket();
  }
  return state;
}

function snapshot(basket) {
  return {
    items: basket.items.map((item) => ({ productId: item.productId, quantity: item.quantity })),
    discountCode: basket.discountCode
  };
}

function commit(basket) {
  state = normaliseBasket(basket);
  writeStoredBasket(state);
  return snapshot(state);
}

export function getBasket() {
  return snapshot(currentBasket());
}

export function getBasketCount() {
  return currentBasket().items.reduce((total, item) => total + item.quantity, 0);
}

export function addToBasket(productId, quantity = 1) {
  const amount = Math.max(1, Math.floor(Number(quantity) || 1));
  const basket = getBasket();
  const existing = basket.items.find((item) => item.productId === productId);
  if (existing) {
    existing.quantity += amount;
  } else {
    basket.items.push({ productId, quantity: amount });
  }
  return commit(basket);
}

export function setBasketQuantity(productId, quantity) {
  const amount = Math.floor(Number(quantity));
  if (!Number.isFinite(amount) || amount < 1) {
    return removeFromBasket(productId);
  }
  const basket = getBasket();
  const line = basket.items.find((item) => item.productId === productId);
  if (!line) return snapshot(currentBasket());
  line.quantity = amount;
  return commit(basket);
}

export function removeFromBasket(productId) {
  const basket = getBasket();
  basket.items = basket.items.filter((item) => item.productId !== productId);
  return commit(basket);
}

export function clearBasket() {
  return commit(emptyBasket());
}

export function setBasketDiscount(code) {
  const basket = getBasket();
  basket.discountCode = typeof code === 'string' && code ? code : null;
  return commit(basket);
}
