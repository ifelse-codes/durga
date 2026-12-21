import { products } from '../products.js';
import { searchProducts } from '../search.js';
import { formatMoney } from '../format.js';
import { initPageChrome, makeElement } from './common.js';

const grid = document.querySelector('#product-grid');
const countElement = document.querySelector('[data-testid="product-count"]');
const emptyState = document.querySelector('#no-results');
const searchInput = document.querySelector('[data-testid="search-input"]');
const searchForm = searchInput ? searchInput.closest('form') : null;

function createProductCard(product) {
  const card = makeElement('article', 'product-card');
  card.setAttribute('data-testid', 'product-card');
  card.setAttribute('data-product-id', product.id);
  card.dataset.tone = product.tone;

  const link = makeElement('a', 'product-link');
  link.href = `./product.html?id=${encodeURIComponent(product.id)}`;

  const media = makeElement('div', 'product-media');
  const image = document.createElement('img');
  image.src = product.image;
  image.alt = product.alt;
  image.width = 400;
  image.height = 400;
  image.loading = 'lazy';
  image.decoding = 'async';
  media.append(image);

  const body = makeElement('div', 'product-card-body');
  const meta = makeElement('div', 'product-card-meta');
  meta.append(makeElement('span', 'product-category', product.category));
  if (product.stock > 0 && product.stock <= 3) {
    meta.append(makeElement('span', 'low-stock', `Only ${product.stock} left`));
  } else if (product.stock <= 0) {
    meta.append(makeElement('span', 'low-stock', 'Out of stock'));
  }

  const title = makeElement('h3', 'product-name', product.name);
  const footer = makeElement('div', 'product-card-footer');
  footer.append(
    makeElement('p', 'product-price', formatMoney(product.price)),
    makeElement('span', 'product-view', 'View piece')
  );

  body.append(meta, title, footer);
  link.append(media, body);
  card.append(link);
  return card;
}

function renderProducts(query) {
  const results = searchProducts(products, query);
  grid.replaceChildren();
  for (const product of results) {
    grid.append(createProductCard(product));
  }
  countElement.textContent = results.length === 1 ? '1 product' : `${results.length} products`;
  emptyState.hidden = results.length !== 0;
}

const initialQuery = new URLSearchParams(window.location.search).get('q') || '';
if (searchInput) {
  searchInput.value = initialQuery;
  searchInput.addEventListener('input', () => renderProducts(searchInput.value));
}
if (searchForm) {
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (searchInput) renderProducts(searchInput.value);
  });
}

initPageChrome();
renderProducts(initialQuery);
