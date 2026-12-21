// Keeps hooks.json true: the test writer trusts it.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'), map = JSON.parse(read('hooks.json'));
const code = { '/index.html': ['js/pages/home.js'], '/product.html': ['js/pages/product.js'], '/basket.html': ['js/pages/basket.js'], '/checkout.html': ['js/pages/checkout.js'], '/help.html': ['js/pages/help.js'] };
const made = (p) => [...read(p).matchAll(/setAttribute\('data-testid',\s*'([a-z-]+)'\)/g)].map((m) => m[1]), written = (p) => [...read(p).matchAll(/data-testid="([a-z-]+)"/g)].map((m) => m[1]);
test('every page has exactly the hooks the map says', () => {
  for (const [page, files] of Object.entries(code)) assert.deepEqual([...new Set([...written(page.slice(1)), ...files.flatMap(made)])].sort(), [...map.everyPage, ...map.pages[page].hooks].sort(), page);
  assert.deepEqual(Object.keys(map.pages).sort(), Object.keys(code).sort());
});
test('links, repeated hooks and pages in the map exist', () => {
  const all = [...map.everyPage, ...Object.values(map.pages).flatMap((p) => p.hooks)];
  for (const h of [...Object.keys(map.goesTo), ...map.onePerProduct, ...map.many, ...map.carriesProductId]) assert.ok(all.includes(h), h);
  // These two hooks sit on the very element that has the product id.
  for (const [p, h] of [['js/pages/home.js', 'product-card'], ['js/pages/basket.js', 'basket-line']]) assert.match(read(p), new RegExp(`(\\w+)\\.setAttribute\\('data-testid', '${h}'\\);\\s+\\1\\.setAttribute\\('data-product-id'`)); for (const p of Object.values(map.goesTo)) assert.ok(map.pages[p], p);
});
