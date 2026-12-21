// Faults found when the departments were reviewed by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { departments as d } from '../src/departments/index.ts';
import type { Ask } from '../../contracts/departments.ts';
const use = { model: 'm', family: 'f', inputTokens: 1, outputTokens: 1, costUsd: 0 };
const says = (made: unknown): Ask => async (q) => ({ text: q.role === 'checker' ? '{"accept":true,"reason":"ok"}' : JSON.stringify(made), use });
const spec = { title: 't', summary: 's', notDoing: [], requirements: [{ id: 'R1', when: 'a', then: 'b' }] };
const scenario = (selector: string) => ({ title: 't', change: 'c', steps: [{ note: 'n', action: 'goto', path: '/index.html' }, { note: 'n', action: 'click', selector, checks: [{ id: 'c1', requirement: 'R1', selector: '[data-testid="total"]', kind: 'visible', equals: true }] }], regressionCheck: 'c1' });
test("a step can reach a button inside one product's card", async () => {
  const run = async (s: string) => (await d.tests(spec, [], ['add', 'total'], says(scenario(s)))).value !== null;
  for (const s of ['[data-testid="add"]', '[data-product-id="mug"] [data-testid="add"]', '[data-testid="add"][data-product-id="mug"]']) assert.ok(await run(s), s);
  for (const s of ['[data-product-id="mug"]', '[data-testid="other"]', '[data-testid="add"] ', '[data-testid="add"], body', 'body [data-testid="add"]', '[data-testid="add"] [data-testid="other"]', '']) assert.equal(await run(s), false, s);
});
test('the reply may talk about a discount code but may not give one away', async () => {
  const complaint = { issueKey: 'D-1', summary: 's', text: 't', reporterAccountId: 'c', url: '' };
  const run = async (text: string) => (await d.reply({ complaint, spec, isLive: true }, says({ text }))).value !== null;
  assert.ok(await run('Thank you for telling us. The discount code now works in small letters too, so please try it again.'));
  for (const t of ['We are sorry about this. Here is a 20% discount for your next order with us.', 'We are sorry. We would like to offer you a voucher for your next order.']) assert.equal(await run(t), false, t);
});
import { readFileSync } from 'node:fs';
test('a hook on the wrong page, a repeated hook and a product page without a product are refused', async () => {
  const files = [{ path: 'shop/hooks.json', content: readFileSync(new URL('../../shop/hooks.json', import.meta.url), 'utf8') }], m = JSON.parse(files[0].content), hooks = [...m.everyPage, ...Object.values(m.pages).flatMap((p: any) => p.hooks)] as string[];
  const T = (s: string) => `[data-testid="${s}"]`, go = (path: string) => ({ note: 'n', action: 'goto', path }), click = (selector: string) => ({ note: 'n', action: 'click', selector });
  const run = async (steps: object[], check: object = { id: 'c1', selector: T('basket-total'), kind: 'visible', equals: true }) => { const r = await d.tests(spec, files, hooks, says({ ...scenario(''), steps: steps.map((s, i) => (i === steps.length - 1 ? { ...s, checks: [{ ...check, requirement: 'R1' }] } : s)) })); return r.value ? 'ok' : r.tries[0].reason!; };
  assert.equal(await run([go('/product.html?id=mug'), click(T('add-to-basket')), click(T('basket-link'))]), 'ok');
  assert.equal(await run([go('/'), click(`[data-product-id="mug"] ${T('product-card')}`), click(T('add-to-basket')), go('/basket.html')]), 'ok');
  const card = await d.tests(spec, files, hooks, says({ ...scenario(''), steps: [go('/'), { ...click(`[data-product-id="mug"] ${T('product-card')}`), checks: [{ id: 'c1', requirement: 'R1', selector: T('stock-note'), kind: 'visible', equals: true }] }] }));
  assert.equal((card.value!.steps[1] as any).selector, '[data-testid="product-card"][data-product-id="mug"]', 'the card itself carries the product id');
  assert.match(await run([go('/index.html'), click(T('add-to-basket')), click(T('basket-link'))]), /step 2 uses add-to-basket, which is not on \/index.html. It is on \/product.html/);
  assert.match(await run([go('/product.html'), click(T('basket-link'))]), /without a product/); assert.match(await run([go('/shop.html')]), /not a page/);
  assert.match(await run([go('/product.html?id=mug')]), /check c1 uses basket-total, which is not on \/product.html/); assert.match(await run([go('/basket.html'), click(T('line-increase'))]), /must name the product/);
  assert.equal(await run([go('/index.html')], { id: 'c1', selector: T('product-card'), kind: 'count', equals: 9 }), 'ok');
});
