import {
  getBasket,
  setBasketQuantity,
  removeFromBasket,
  setBasketDiscount
} from '../basket.js';
import { getProduct } from '../products.js';
import { applyDiscount, discountAmount } from '../discount.js';
import { deliveryFee } from '../delivery.js';
import { formatMoney } from '../format.js';
import { initPageChrome, makeElement, updateBasketCount } from './common.js';

const linesElement = document.querySelector('#basket-lines');
const emptyElement = document.querySelector('#basket-empty');
const subtotalElement = document.querySelector('[data-testid="basket-subtotal"]');
const discountElement = document.querySelector('[data-testid="basket-discount"]');
const deliveryElement = document.querySelector('[data-testid="basket-delivery"]');
const totalElement = document.querySelector('[data-testid="basket-total"]');
const discountLabel = document.querySelector('#discount-label');
const discountForm = document.querySelector('#discount-form');
const discountInput = document.querySelector('[data-testid="discount-input"]');
const discountMessage = document.querySelector('[data-testid="discount-message"]');

function totalsFor(basket) {
  const lines = basket.items
    .map((item) => ({ item, product: getProduct(item.productId) }))
    .filter((line) => line.product !== null);

  const subtotal = lines.reduce(
    (sum, line) => sum + line.product.price * line.item.quantity,
    0
  );

  let percent = 0;
  let code = null;
  if (basket.discountCode) {
    const applied = applyDiscount(basket.discountCode);
    if (applied.valid) {
      percent = applied.percent;
      code = applied.code;
    }
  }

  const discount = discountAmount(subtotal, percent);
  const delivery = deliveryFee(subtotal - discount);
  const total = subtotal - discount + delivery;

  return { lines, subtotal, discount, code, delivery, total };
}

function createBasketLine(line) {
  const { item, product } = line;
  const article = makeElement('article', 'basket-line');
  article.setAttribute('data-testid', 'basket-line');
  article.setAttribute('data-product-id', product.id);

  const media = makeElement('div', 'line-media');
  const image = document.createElement('img');
  image.src = product.image;
  image.alt = product.alt;
  image.width = 400;
  image.height = 400;
  media.append(image);

  const info = makeElement('div', 'line-info');
  const title = makeElement('h3', 'line-title');
  const link = makeElement('a', '', product.name);
  link.href = `./product.html?id=${encodeURIComponent(product.id)}`;
  title.append(link);

  const unit = makeElement('p', 'line-unit', `${formatMoney(product.price)} each`);

  const controls = makeElement('div', 'line-controls');
  const decrease = makeElement('button', 'qty-button', '−');
  decrease.type = 'button';
  decrease.setAttribute('data-testid', 'line-decrease');
  decrease.setAttribute('aria-label', `Decrease quantity of ${product.name}`);
  decrease.disabled = item.quantity <= 1;
  decrease.addEventListener('click', () => {
    setBasketQuantity(product.id, item.quantity - 1);
    renderBasket();
  });

  const quantity = makeElement('span', 'line-quantity', String(item.quantity));
  quantity.setAttribute('data-testid', 'line-quantity');
  quantity.setAttribute('aria-label', `Quantity of ${product.name}`);

  const increase = makeElement('button', 'qty-button', '+');
  increase.type = 'button';
  increase.setAttribute('data-testid', 'line-increase');
  increase.setAttribute('aria-label', `Increase quantity of ${product.name}`);
  increase.addEventListener('click', () => {
    setBasketQuantity(product.id, item.quantity + 1);
    renderBasket();
  });

  const remove = makeElement('button', 'link-button', 'Remove');
  remove.type = 'button';
  remove.setAttribute('data-testid', 'line-remove');
  remove.setAttribute('aria-label', `Remove ${product.name} from basket`);
  remove.addEventListener('click', () => {
    removeFromBasket(product.id);
    renderBasket();
  });

  controls.append(decrease, quantity, increase, remove);
  info.append(title, unit, controls);

  const lineTotal = makeElement('p', 'line-total', formatMoney(product.price * item.quantity));

  article.append(media, info, lineTotal);
  return article;
}

function renderBasket() {
  const basket = getBasket();
  const totals = totalsFor(basket);

  linesElement.replaceChildren();
  for (const line of totals.lines) {
    linesElement.append(createBasketLine(line));
  }

  linesElement.hidden = totals.lines.length === 0;
  emptyElement.hidden = totals.lines.length !== 0;

  subtotalElement.textContent = formatMoney(totals.subtotal);
  discountElement.textContent = formatMoney(-totals.discount);
  deliveryElement.textContent = formatMoney(totals.delivery);
  totalElement.textContent = formatMoney(totals.total);
  discountLabel.textContent = totals.code ? `Discount (${totals.code})` : 'Discount';

  updateBasketCount();
}

if (discountForm) {
  discountForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = applyDiscount(discountInput.value);
    if (!result.valid) {
      discountMessage.textContent = result.message;
      discountMessage.classList.add('is-error');
      discountInput.setAttribute('aria-invalid', 'true');
      return;
    }
    setBasketDiscount(result.code);
    discountMessage.textContent = result.message;
    discountMessage.classList.remove('is-error');
    discountInput.setAttribute('aria-invalid', 'false');
    renderBasket();
  });
}

if (discountInput) {
  discountInput.addEventListener('input', () => {
    if (discountMessage.classList.contains('is-error')) {
      discountMessage.textContent = '';
      discountMessage.classList.remove('is-error');
      discountInput.setAttribute('aria-invalid', 'false');
    }
  });
}

const startingBasket = getBasket();
if (startingBasket.discountCode) {
  const existing = applyDiscount(startingBasket.discountCode);
  if (existing.valid) discountMessage.textContent = existing.message;
}

initPageChrome();
renderBasket();
