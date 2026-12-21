import test from 'node:test';
import assert from 'node:assert/strict';
import { hmacOk } from '../src/bytes.ts';
import { forgeSecret, forgeWrites, isForgeUrl, liveShop } from '../src/outside.ts';
import { digestsOf } from '../src/steps.ts';
import { Stuck } from '../src/steps.ts';

const I = '4a6d16a1-bf25-4ddb-9a1a-3a781c11af3d', URL_ = 'https://4a6d16a1-bf25-4ddb-9a1a-3a781c11af3d.webtrigger.atlassian.app/public/XUBR5WnG2Hk2V52APDdGaRSDm', M = 'm'.repeat(40);
test('only a Forge web trigger may receive signed requests', () => {
  assert.ok(isForgeUrl(URL_, I)); assert.ok(isForgeUrl(URL_, `ari:cloud:ecosystem::installation/${I}`)); assert.equal(isForgeUrl(URL_, `ari:cloud:ecosystem::app/${I}`), false); assert.equal(isForgeUrl(URL_.replace('4a6d16a1', '5a6d16a1'), I), false, "another site's address"); assert.equal(isForgeUrl(URL_, '.*'), false);
  for (const u of [null, '', URL_.replace('https', 'http'), `${URL_}?a=b`, `${URL_}/x`, URL_.replace('.app/', '.app.evil.example/'), URL_.replace('webtrigger.', 'evil.'), 'https://evil.example/public/XUBR5WnG2Hk2V52APDdGaRSDm', `https://u:p@${URL_.slice(8)}`, `${URL_}\n`]) assert.equal(isForgeUrl(u, I), false, String(u));
});
test('a write is signed, expires, and carries a key that makes repeats harmless', async () => {
  const s = await forgeSecret(M, 'i1'); assert.notEqual(s, await forgeSecret(M, 'i2')); let sent: any;
  const w = forgeWrites(URL_, I, s, (async (url: string, init: any) => { sent = { url, ...init }; return Response.json({ issueKey: 'DUR-12', url: 'u' }); }) as any, () => 1000);
  assert.equal((await w.createIssue('issue:r', { title: 't', spec: {} as any, complaints: [] })).issueKey, 'DUR-12');
  const b = JSON.parse(sent.body); assert.deepEqual([b.kind, b.key, b.expiresAt], ['create-issue', 'issue:r', 61_000]); assert.ok(await hmacOk(s, `forge.v1.${sent.body}`, sent.headers['x-durga-signature']));
});
test('no address is a clear stop; a refusal is an error without the reply text', async () => {
  await assert.rejects(forgeWrites(null, I, M).reply('k', { issueKey: 'A-1', text: 't' }), Stuck);
  await assert.rejects(forgeWrites(URL_, I, M, (async () => new Response('private', { status: 500 })) as any).reply('k', { issueKey: 'A-1', text: 't' }), (e: Error) => /500/.test(e.message) && !/private/.test(e.message));
  await assert.rejects(forgeWrites(URL_, I, M, (async () => Response.json({ issueKey: '../x' })) as any).createIssue('k', {} as any), /no issue key/);
});
test('the live shop is read like a visitor, and any difference is named', async () => {
  const c = 'a'.repeat(40), files = await digestsOf({ 'index.html': 'hi', 'version.json': '{"version":"dev"}' }), site = (o: Record<string, Response>) => ({ fetch: async (u: string) => o[u.split('/').at(-1)!] });
  const v = () => Response.json({ version: 'a', commit: c }); assert.equal(await liveShop({}, site({ 'index.html': new Response('hi'), 'version.json': v() }), 's').check(c, files), null);
  assert.match((await liveShop({}, site({ 'index.html': new Response('', { status: 404 }), 'version.json': v() }), 's').check(c, files))!, /index.html \(404\)/);
  assert.match((await liveShop({}, site({ 'index.html': new Response('hacked'), 'version.json': v() }), 's').check(c, files))!, /not the approved/);
  assert.match((await liveShop({}, site({ 'index.html': new Response('hi'), 'version.json': Response.json({ commit: 'b' }) }), 's').check(c, files))!, /version.json is not/);
});
test('the Forge app signs and checks exactly the way the front door does', async () => {
  const { createRequire } = await import('node:module'), { sign } = createRequire(import.meta.url)('../../forge-app/src/writes.js'), { hmac } = await import('../src/bytes.ts');
  for (const body of ['{"a":1}', '{"t":"café £"}']) assert.equal(sign('s'.repeat(64), body), await hmac('s'.repeat(64), `forge.v1.${body}`));
});
