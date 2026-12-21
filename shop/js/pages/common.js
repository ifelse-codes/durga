import { getBasketCount } from '../basket.js';

export function updateBasketCount() {
  const count = getBasketCount();
  const elements = document.querySelectorAll('[data-testid="basket-count"]');
  for (const element of elements) {
    element.textContent = String(count);
  }
}

export async function loadShopVersion() {
  const elements = document.querySelectorAll('[data-testid="shop-version"]');
  if (elements.length === 0) return;
  let version = 'unavailable';
  try {
    const response = await fetch('./version.json');
    if (!response.ok) throw new Error('Version request failed');
    const data = await response.json();
    if (data && typeof data.version === 'string' && data.version.trim()) {
      version = data.version;
    }
  } catch (error) {
    version = 'unavailable';
  }
  for (const element of elements) {
    element.textContent = version;
  }
}

export function initPageChrome() {
  updateBasketCount();
  loadShopVersion();
}

export function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
