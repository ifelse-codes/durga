// Runs against the real local Workers runtime. Usage: node --test test/shop-host.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};
const freePort = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

let child, base, dir, log = '';
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'durga-shop-rt-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn('node_modules/.bin/wrangler', ['dev', '--config', 'test/wrangler.shop.test.jsonc', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(await freePort()), '--persist-to', dir], { detached: true, env: { ...process.env, CI: '1' } });
  await new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error(`Runtime did not start:\n${log}`)), 60_000);
    const see = (d) => { log += d; if (/Ready on/.test(log)) { clearTimeout(timer); ok(); } };
    child.stdout.on('data', see); child.stderr.on('data', see);
    child.on('exit', (c) => { clearTimeout(timer); no(new Error(`Runtime stopped (${c}):\n${log}`)); });
  });
});
after(async () => {
  if (child && child.exitCode === null) { const gone = new Promise((ok) => child.once('exit', ok)); process.kill(-child.pid, 'SIGTERM'); await gone; }
  rmSync(dir, { recursive: true, force: true });
});

let shops = 0;
const slug = () => { shops += 1; return `s${String(shops).padStart(4, '0')}`.padEnd(24, 'z'); };
const commit = (label) => createHash('sha1').update(label).digest('hex');
const page = (text) => `<!doctype html><html><body><p>${text}</p></body></html>`;

const call = async (shop, ...calls) => {
  const r = await fetch(`${base}/__do`, { method: 'POST', body: JSON.stringify({ slug: shop, calls }) });
  assert.equal(r.status, 200, await r.clone().text());
  return r.json();
};
const one = async (shop, name, ...args) => (await call(shop, [name, ...args]))[0];
const attempt = async (shop, name, ...args) => {
  const r = await fetch(`${base}/__try`, { method: 'POST', body: JSON.stringify({ slug: shop, calls: [[name, ...args]] }) });
  assert.equal(r.status, 200, await r.clone().text());
  return (await r.json())[0];
};
const works = async (shop, name, ...args) => {
  const result = await attempt(shop, name, ...args);
  assert.equal(result.ok, true, result.error);
  return result.value;
};
const fails = async (shop, name, ...args) => {
  const result = await attempt(shop, name, ...args);
  assert.equal(result.ok, false, `${name} should have thrown`);
};

const checkHeaders = (response) => {
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
  assert.equal(response.headers.get('content-security-policy'), POLICY);
};

const shopRoot = fileURLToPath(new URL('../../shop/', import.meta.url));
const allowed = /\.(html|css|js|json|svg)$/;
function walk(directory, prefix = '') {
  const out = {};
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) Object.assign(out, walk(full, rel));
    else if (allowed.test(entry.name)) out[rel] = readFileSync(full, 'utf8');
  }
  return out;
}
const shopFiles = walk(shopRoot);
const typeFor = (path) => TYPES[path.slice(path.lastIndexOf('.'))];

test('serves every real shop file after saving and going live', async () => {
  const shop = slug(), c = commit('real-shop');
  assert.deepEqual(await one(shop, 'state'), { live: null, previous: null, changedAt: null });
  const files = walk(shopRoot);
  assert.ok(Object.keys(files).length > 20);
  assert.ok('index.html' in files);
  await one(shop, 'save', c, files);
  assert.deepEqual(await one(shop, 'state'), { live: null, previous: null, changedAt: null });
  assert.deepEqual(await one(shop, 'goLive', c), { commit: c, previous: null });
  const state = await one(shop, 'state');
  assert.equal(state.live, c);
  assert.equal(state.previous, null);
  assert.match(state.changedAt, /^\d{4}-\d{2}-\d{2}T/);

  const versionJson = JSON.stringify({ version: c.slice(0, 7), commit: c });
  for (const [path, saved] of Object.entries(files)) {
    const r = await fetch(`${base}/s/${shop}/${path}`);
    assert.equal(r.status, 200, path);
    checkHeaders(r);
    assert.equal(r.headers.get('content-type'), typeFor(path), path);
    assert.equal(r.headers.get('x-shop-version'), c, path);
    assert.equal(await r.text(), path === 'version.json' ? versionJson : saved, path);
  }
  const root = await fetch(`${base}/s/${shop}/`);
  assert.equal(root.status, 200);
  checkHeaders(root);
  assert.equal(root.headers.get('x-shop-version'), c);
  assert.equal(await root.text(), files['index.html']);

  const redirect = await fetch(`${base}/s/${shop}`, { redirect: 'manual' });
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), `/s/${shop}/`);
  checkHeaders(redirect);
  await redirect.text();
});

test('a second version, undo, repeated undo and wrong-commit undo', async () => {
  const shop = slug();
  const v1 = commit('undo-v1'), v2 = commit('undo-v2'), v3 = commit('undo-v3');
  await one(shop, 'save', v1, { 'index.html': page('one') });
  await one(shop, 'save', v2, { 'index.html': page('two') });
  await one(shop, 'save', v3, { 'index.html': page('three') });
  assert.deepEqual(await one(shop, 'goLive', v1), { commit: v1, previous: null });
  assert.deepEqual(await one(shop, 'goLive', v2), { commit: v2, previous: v1 });
  assert.equal(await (await fetch(`${base}/s/${shop}/`)).text(), page('two'));

  const beforeRepeat = await one(shop, 'state');
  assert.deepEqual(await one(shop, 'goLive', v2), { commit: v2, previous: v1 });
  assert.deepEqual(await one(shop, 'state'), beforeRepeat);

  assert.deepEqual(await one(shop, 'undo', v2), { commit: v1, undone: v2 });
  const undid = await one(shop, 'state');
  assert.equal(undid.live, v1);
  assert.equal(undid.previous, null);
  assert.notEqual(undid.changedAt, beforeRepeat.changedAt);
  assert.equal(await (await fetch(`${base}/s/${shop}/`)).text(), page('one'));

  assert.deepEqual(await one(shop, 'undo', v2), { commit: v1, undone: v2 });
  assert.deepEqual(await one(shop, 'state'), undid);
  await fails(shop, 'undo', v3);
  await fails(shop, 'undo', v1);
  assert.deepEqual(await one(shop, 'state'), undid);
});

test('goLive of an unknown commit throws and changes nothing', async () => {
  const shop = slug(), c = commit('known');
  await fails(shop, 'goLive', commit('unknown'));
  assert.deepEqual(await one(shop, 'state'), { live: null, previous: null, changedAt: null });
  await one(shop, 'save', c, { 'index.html': page('known') });
  await one(shop, 'goLive', c);
  const before = await one(shop, 'state');
  await fails(shop, 'goLive', commit('also-unknown'));
  assert.deepEqual(await one(shop, 'state'), before);
});

test('saving the same commit twice is harmless, different content throws', async () => {
  const shop = slug(), c = commit('same-twice');
  const files = { 'index.html': page('steady'), 'js/app.js': 'export const a = 1;' };
  await one(shop, 'save', c, files);
  await one(shop, 'save', c, { 'js/app.js': 'export const a = 1;', 'index.html': page('steady') });
  await one(shop, 'goLive', c);
  const before = await one(shop, 'state');
  await one(shop, 'save', c, files);
  assert.deepEqual(await one(shop, 'state'), before);
  await fails(shop, 'save', c, { ...files, 'index.html': page('changed') });
  await fails(shop, 'save', c, { ...files, 'js/extra.js': '1' });
  assert.equal(await (await fetch(`${base}/s/${shop}/`)).text(), page('steady'));
});

test('every path rule is enforced', async () => {
  const shop = slug();
  const bad = async (label, path) => {
    await fails(shop, 'save', commit(`path-bad-${label}`), { 'index.html': page('ok'), [path]: 'x' });
  };
  await bad('leading-slash', '/index2.html');
  await bad('parent', '../index.html');
  await bad('parent-inner', 'js/../index.html');
  await bad('double-slash', 'js//app.js');
  await bad('dot-file', '.hidden.js');
  await bad('dot-part', 'js/.hidden.js');
  await bad('space', 'bad name.js');
  await bad('question', 'bad?.js');
  await bad('backslash', 'js\\app.js');
  await bad('too-long', `${'a'.repeat(118)}.js`);
  await bad('txt-ending', 'notes.txt');
  await bad('mjs-ending', 'test.mjs');
  await bad('no-ending', 'noext');
  await bad('uppercase-ending', 'page.HTML');
  await bad('trailing-slash', 'dir/');
  await bad('empty', '');

  await fails(shop, 'save', commit('path-no-index'), { 'page.html': page('no index') });
  await one(shop, 'save', commit('path-good'), {
    'index.html': page('good'),
    'js/basket.js': 'export {};',
    'a_b-c.D9.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    'data/help.json': '[]',
    'styles/main.css': 'body{}',
  });
  await one(shop, 'save', commit('path-long-good'), {
    'index.html': page('long'),
    [`${'a'.repeat(115)}.html`]: page('long file'),
  });
  await fails(shop, 'save', 'a'.repeat(39), { 'index.html': page('x') });
  await fails(shop, 'save', 'a'.repeat(41), { 'index.html': page('x') });
  await fails(shop, 'save', 'g'.repeat(40), { 'index.html': page('x') });
});

test('every size rule is enforced', async () => {
  const shop = slug();
  await fails(shop, 'save', commit('size-empty'), {});
  await fails(shop, 'save', commit('size-missing-index'), { 'page.html': page('x') });
  await fails(shop, 'save', commit('size-not-text'), { 'index.html': 42 });

  const eighty = { 'index.html': page('home') };
  for (let i = 0; i < 79; i += 1) eighty[`f${i}.js`] = 'x';
  await one(shop, 'save', commit('size-eighty'), eighty);
  const eightyOne = { 'index.html': page('home') };
  for (let i = 0; i < 80; i += 1) eightyOne[`f${i}.js`] = 'x';
  await fails(shop, 'save', commit('size-eighty-one'), eightyOne);

  await one(shop, 'save', commit('size-file-max'), { 'index.html': 'a'.repeat(300_000) });
  await fails(shop, 'save', commit('size-file-over'), { 'index.html': 'a'.repeat(300_001) });

  const max = 'a'.repeat(300_000);
  await one(shop, 'save', commit('size-total-max'), {
    'index.html': max, 'a.js': max, 'b.css': max, 'c.json': max, 'd.svg': max,
  });
  await fails(shop, 'save', commit('size-total-over'), {
    'index.html': max, 'a.js': max, 'b.css': max, 'c.json': max, 'd.svg': max, 'e.js': 'x',
  });
});

test('two shops do not see each other', async () => {
  const a = slug(), b = slug();
  const ca = commit('shop-a'), cb = commit('shop-b');
  await one(a, 'save', ca, { 'index.html': page('shop A') });
  await one(b, 'save', cb, { 'index.html': page('shop B') });
  await one(a, 'goLive', ca);
  await one(b, 'goLive', cb);
  assert.equal(await (await fetch(`${base}/s/${a}/`)).text(), page('shop A'));
  assert.equal(await (await fetch(`${base}/s/${b}/`)).text(), page('shop B'));
  assert.equal((await one(a, 'state')).live, ca);
  assert.equal((await one(b, 'state')).live, cb);
  await fails(a, 'goLive', cb);
  await one(b, 'save', commit('shop-b-2'), { 'index.html': page('shop B2') });
  await one(a, 'save', commit('shop-a-2'), { 'index.html': page('shop A2') });
  assert.equal(await (await fetch(`${base}/s/${a}/`)).text(), page('shop A'));
  assert.equal(await (await fetch(`${base}/s/${b}/`)).text(), page('shop B'));
});

test('all three kinds of missing page return the same 404 and headers', async () => {
  const unknown = slug(), noLive = slug(), live = slug();
  await one(noLive, 'save', commit('no-live'), { 'index.html': page('not live') });
  const liveCommit = commit('live-missing');
  await one(live, 'save', liveCommit, { 'index.html': page('live') });
  await one(live, 'goLive', liveCommit);

  const urls = [
    `${base}/s/${unknown}/`,
    `${base}/s/${noLive}/`,
    `${base}/s/${live}/missing.html`,
  ];
  const responses = await Promise.all(urls.map((url) => fetch(url)));
  const bodies = await Promise.all(responses.map((r) => r.text()));
  for (const r of responses) {
    assert.equal(r.status, 404);
    checkHeaders(r);
    assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(r.headers.get('x-shop-version'), null);
  }
  assert.equal(bodies[0], bodies[1]);
  assert.equal(bodies[1], bodies[2]);
  assert.match(bodies[0], /This page is not here\./);
  assert.doesNotMatch(bodies[0], new RegExp(unknown));

  const invalidSlug = await fetch(`${base}/s/not-a-slug/`);
  assert.equal(invalidSlug.status, 404);
  assert.equal(await invalidSlug.text(), bodies[0]);
  const elsewhere = await fetch(`${base}/somewhere-else`);
  assert.equal(elsewhere.status, 404);
  assert.equal(await elsewhere.text(), bodies[0]);
});

test('HEAD, 405, health and trailing-slash paths', async () => {
  const shop = slug(), c = commit('head');
  const files = { 'index.html': page('head home'), 'docs/index.html': page('docs home') };
  await one(shop, 'save', c, files);
  await one(shop, 'goLive', c);

  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  checkHeaders(health);
  assert.equal(health.headers.get('content-type'), 'application/json');
  assert.equal(await health.text(), '{"ok":true}');

  const healthHead = await fetch(`${base}/health`, { method: 'HEAD' });
  assert.equal(healthHead.status, 200);
  checkHeaders(healthHead);
  assert.equal(await healthHead.text(), '');

  const head = await fetch(`${base}/s/${shop}/index.html`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  checkHeaders(head);
  assert.equal(head.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(head.headers.get('x-shop-version'), c);
  assert.equal(await head.text(), '');

  const headMissing = await fetch(`${base}/s/${shop}/missing.html`, { method: 'HEAD' });
  assert.equal(headMissing.status, 404);
  checkHeaders(headMissing);
  assert.equal(headMissing.headers.get('x-shop-version'), null);
  assert.equal(await headMissing.text(), '');

  for (const [method, path] of [['POST', `/s/${shop}/`], ['PUT', `/s/${shop}/index.html`], ['DELETE', '/health'], ['PATCH', '/anything']]) {
    const r = await fetch(`${base}${path}`, { method });
    assert.equal(r.status, 405, `${method} ${path}`);
    checkHeaders(r);
    await r.text();
  }

  const docs = await fetch(`${base}/s/${shop}/docs/`);
  assert.equal(docs.status, 200);
  assert.equal(await docs.text(), page('docs home'));
});

test('version.json is always generated by the host', async () => {
  const shop = slug(), c = commit('version-lie');
  await one(shop, 'save', c, { 'index.html': page('version'), 'version.json': '{"version":"lies"}' });
  await one(shop, 'goLive', c);
  const expected = JSON.stringify({ version: c.slice(0, 7), commit: c });
  const r = await fetch(`${base}/s/${shop}/version.json`);
  assert.equal(r.status, 200);
  checkHeaders(r);
  assert.equal(r.headers.get('content-type'), 'application/json');
  assert.equal(r.headers.get('x-shop-version'), c);
  assert.equal(await r.text(), expected);
  assert.deepEqual(await one(shop, 'read', 'version.json'), { commit: c, content: expected, type: 'application/json' });
  assert.equal(await one(shop, 'read', 'index.html').then((v) => v.content), page('version'));

  const bare = slug(), cb = commit('version-bare');
  await one(bare, 'save', cb, { 'index.html': page('bare') });
  await one(bare, 'goLive', cb);
  assert.equal(await (await fetch(`${base}/s/${bare}/version.json`)).text(), JSON.stringify({ version: cb.slice(0, 7), commit: cb }));
});

test('pruning keeps the newest 20 and never drops live or previous', async () => {
  const shop = slug();
  const p0 = commit('prune-p0'), p1 = commit('prune-p1'), p2 = commit('prune-p2');
  await one(shop, 'save', p0, { 'index.html': page('p0') });
  await one(shop, 'save', p1, { 'index.html': page('p1') });
  await one(shop, 'goLive', p1);
  await one(shop, 'save', p2, { 'index.html': page('p2') });
  await one(shop, 'goLive', p2);
  const newest = [];
  for (let i = 0; i < 20; i += 1) {
    const c = commit(`prune-new-${i}`);
    newest.push(c);
    await one(shop, 'save', c, { 'index.html': page(`new ${i}`) });
  }
  await fails(shop, 'goLive', p0);
  assert.deepEqual(await one(shop, 'goLive', p1), { commit: p1, previous: p2 });
  assert.deepEqual(await one(shop, 'goLive', p2), { commit: p2, previous: p1 });
  assert.deepEqual(await one(shop, 'goLive', newest[0]), { commit: newest[0], previous: p2 });
  assert.equal(await (await fetch(`${base}/s/${shop}/`)).text(), page('new 0'));
});

test('five goLive calls at once leave one clear answer', async () => {
  const shop = slug();
  const v1 = commit('race-v1'), v2 = commit('race-v2');
  await one(shop, 'save', v1, { 'index.html': page('race one') });
  await one(shop, 'save', v2, { 'index.html': page('race two') });
  await one(shop, 'goLive', v1);
  const results = await Promise.all(Array.from({ length: 5 }, () => one(shop, 'goLive', v2)));
  for (const result of results) assert.deepEqual(result, { commit: v2, previous: v1 });
  const state = await one(shop, 'state');
  assert.equal(state.live, v2);
  assert.equal(state.previous, v1);
  assert.equal(await (await fetch(`${base}/s/${shop}/`)).text(), page('race two'));
});

test('read and state on a new shop create no stored data', async () => {
  const shop = slug();
  const stateCall = await attempt(shop, 'state');
  assert.equal(stateCall.ok, true);
  assert.deepEqual(stateCall.value, { live: null, previous: null, changedAt: null });
  const readIndex = await attempt(shop, 'read', 'index.html');
  assert.equal(readIndex.ok, true);
  assert.equal(readIndex.value, null);
  const readVersion = await attempt(shop, 'read', 'version.json');
  assert.equal(readVersion.ok, true);
  assert.equal(readVersion.value, null);
  await fails(shop, 'goLive', commit('new-shop-unknown'));
  await fails(shop, 'undo', commit('new-shop-undo'));
  assert.deepEqual(await one(shop, 'state'), { live: null, previous: null, changedAt: null });

  const liveShop = slug(), c = commit('read-paths');
  await one(liveShop, 'save', c, { 'index.html': page('read') });
  await one(liveShop, 'goLive', c);
  assert.equal(await one(liveShop, 'read', '../index.html'), null);
  assert.equal(await one(liveShop, 'read', '/index.html'), null);
  assert.equal(await one(liveShop, 'read', 'missing.js'), null);
});
