import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPatch, hiddenErrors, readChanges, scan } from '../src/patch.ts';
import { Bitbucket, BitbucketError } from '../src/bitbucket.ts';

const F = 'shop/js/discount.js';
const run = (path: string, content: string | null, allowed = [path], before: [string, string | null][] = []) => checkPatch([{ path, content }], allowed, new Map(before));
test('a small change in scope is fine', () => assert.deepEqual(run(F, 'new', [F], [[F, 'old']]), []));
test('refused changes', () => {
  for (const [p, c, allowed, want] of [
    ['proof/r1/scenario.json', 'x', undefined, /protected/], ['shop/js/cart.js', 'x', [F], /outside/], ['worker/src/index.ts', 'x', undefined, /outside/],
    ['shop/../worker/x.js', 'x', undefined, /not allowed/], ['/shop/a.js', 'x', undefined, /outside/], ['shop/.env', 'x', undefined, /not allowed/],
    ['shop//a.js', 'x', undefined, /not allowed/], ['bitbucket-pipelines.yml', 'x', undefined, /outside/], [F, 'x'.repeat(100_001), undefined, /large/],
  ] as [string, string, string[] | undefined, RegExp][]) assert.match(run(p, c, allowed).join(' '), want, p);
  assert.match(run(F, 'same', [F], [[F, 'same']]).join(), /not really/);
  assert.match(checkPatch([], [], new Map()).join(), /Nothing/);
  const seven = Array.from({ length: 7 }, (_, i) => ({ path: `shop/${i}.js`, content: 'x' }));
  assert.match(checkPatch(seven, seven.map((f) => f.path), new Map()).join(), /limit is 6/);
  assert.match(checkPatch([{ path: F, content: 'a' }, { path: F, content: 'b' }], [F], new Map()).join(), /twice/);
});
test('hidden errors are found, honest ones are not', () => {
  for (const c of ['try{a()}catch{}', 'try{a()}catch(e){ }', 'catch (e) { /* ignore */ }', 'catch (e) {\n // nothing\n}', 'p.catch(() => {})', 'p.catch((e)=>{ })', 'p.catch(function (e) {})']) assert.equal(hiddenErrors(c), 1, c);
  for (const c of ['catch (e) { show(e) }', 'p.catch((e) => report(e))', 'const u = "https://x"; catch (e) { return null; }']) assert.equal(hiddenErrors(c), 0, c);
  assert.match(run(F, 'try{}catch{}').join(), /hides an error/);
  assert.deepEqual(run(F, 'try{}catch{};1', [F], [[F, 'try{}catch{}']]), []);
});
test('scan finds planted problems with the right line', () => {
  const rule = (text: string) => scan([{ path: F, content: `ok\n${text}` }]).map((f) => `${f.rule}:${f.line}`);
  for (const [text, want] of [
    ['const k = "AKIA' + 'ABCDEFGHIJKLMNOP"', 'secret:2'], ['const apiKey = "abcd1234abcd1234abcd"', 'secret:2'], ['eval(x)', 'runs-text-as-code:2'], ['new Function("a")', 'runs-text-as-code:2'],
    ['el.innerHTML = q', 'unsafe-html:2'], ['document.write(q)', 'unsafe-html:2'], ['a.href = "javascript:x"', 'unsafe-link:2'], ['fetch("https://evil.example/x")', 'outside-call:2'], ['<script src="//evil.example/x.js">', 'outside-call:2'],
  ]) assert.ok(rule(text).includes(want), text);
  for (const text of ['el.textContent = q', 'if (a.innerHTML === b) {}', 'fetch("./help.json")', 'const total = evaluate(x)', '// see https://example.com']) assert.deepEqual(rule(text), [], text);
  assert.deepEqual(scan([{ path: F, content: null }]), []);
});
test('odd results are not read as changes', () => {
  for (const v of [null, {}, 'x', [1], [{ path: 1, content: '' }], [{ path: 'a' }]]) assert.equal(readChanges(v), null);
  assert.deepEqual(readChanges([{ path: 'a', content: null, extra: 1 }]), [{ path: 'a', content: null }]);
});

const H = 'a'.repeat(40);
const fake = (status: number, body: unknown) => {
  const sent: { url: string; init: RequestInit }[] = [];
  const http = (async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
  return { sent, bb: new Bitbucket({ workspace: 'w', slug: 's', token: 'SECRET' }, http) };
};
test('Bitbucket errors never carry the token or the reply', async () => {
  const { bb } = fake(403, { error: 'SECRET quoted back' });
  await assert.rejects(bb.head('main'), (e: Error) => e instanceof BitbucketError && e.status === 403 && !/SECRET/.test(e.message + e.stack));
});
test('a reply without a real commit is an error', async () => {
  await assert.rejects(fake(200, {}).bb.head('main')); await assert.rejects(fake(200, { merge_commit: { hash: 'abc' } }).bb.merge(1, 'm'));
  assert.equal(await fake(200, { target: { hash: H } }).bb.head('durga/r1'), H);
});
test('a missing file is null, any other problem is an error', async () => {
  assert.equal(await fake(404, {}).bb.readFile(H, F), null); await assert.rejects(fake(500, {}).bb.readFile(H, F)); await assert.rejects(fake(200, 'x').bb.readFile('main', F));
});
test('a result is shown on one exact commit', async () => {
  const { bb, sent } = fake(201, {});
  await bb.setStatus(H, 'durga-proof', 'FAILED', 'Praman', 'Not proven', 'https://github.com/o/r/actions/runs/1');
  assert.ok(sent[0].url.endsWith(`/commit/${H}/statuses/build`)); assert.equal(JSON.parse(String(sent[0].init.body)).state, 'FAILED');
  await assert.rejects(bb.setStatus('main', 'k', 'FAILED', 'n', 'd', 'u'));
});
