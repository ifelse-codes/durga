import { getProduct } from '../products.js';
import { addToBasket } from '../basket.js';
import { formatMoney } from '../format.js';
import { initPageChrome, makeElement, updateBasketCount } from './common.js';

const detail = document.querySelector('#product-detail');
const missing = document.querySelector('#product-missing');
const breadcrumbCurrent = document.querySelector('#breadcrumb-current');

function stockLabel(stock) {
  if (stock <= 0) return 'Out of stock';
  if (stock <= 3) return `Only ${stock} left`;
  return 'In stock';
}

function renderProduct(product) {
  document.title = `${product.name} | Fernhill Pottery`;
  if (breadcrumbCurrent) breadcrumbCurrent.textContent = product.name;

  const layout = makeElement('div', 'product-layout');

  const media = makeElement('div', 'product-media product-media-large');
  media.dataset.tone = product.tone;
  const image = document.createElement('img');
  image.src = product.image;
  image.alt = product.alt;
  image.width = 400;
  image.height = 400;
  media.append(image);

  const info = makeElement('div', 'product-info');
  const category = makeElement('p', 'eyebrow', product.category);
  const title = makeElement('h1', 'product-title', product.name);
  const price = makeElement('p', 'product-price product-price-large', formatMoney(product.price));
  const description = makeElement('p', 'product-description', product.description);

  const stockNote = makeElement('p', 'stock-note', stockLabel(product.stock));
  stockNote.setAttribute('data-testid', 'stock-note');
  if (product.stock <= 0) stockNote.classList.add('is-out');
  else if (product.stock <= 3) stockNote.classList.add('is-low');

  const addButton = makeElement('button', 'button add-button', 'Add to basket');
  addButton.type = 'button';
  addButton.setAttribute('data-testid', 'add-to-basket');
  if (product.stock <= 0) addButton.disabled = true;

  const status = makeElement('p', 'status-message', '');
  status.setAttribute('role', 'status');

  addButton.addEventListener('click', () => {
    addToBasket(product.id);
    updateBasketCount();
    status.textContent = `${product.name} added to your basket.`;
  });

  const deliveryNote = makeElement(
    'p',
    'delivery-promise',
    'Free delivery on orders of £40 or more.'
  );

  info.append(category, title, price, description, stockNote, addButton, status, deliveryNote);
  layout.append(media, info);
  detail.append(layout);
}

const id = new URLSearchParams(window.location.search).get('id') || '';
const product = getProduct(id);

if (product) {
  renderProduct(product);
} else {
  detail.hidden = true;
  missing.hidden = false;
  document.title = 'Product not found | Fernhill Pottery';
}

initPageChrome();
