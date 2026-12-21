import test from 'node:test';
import assert from 'node:assert/strict';
import { newSlug, prepareShop } from '../src/setup.ts';
import SEED from '../src/seed.json' with { type: 'json' };
import { seed } from '../../scripts/make-seed.mjs';
const files = { 'shop/index.html': '<p>', 'shop/js/a.js': 'a', 'shop/test/a.test.mjs': 't' };
function world(crash: string[] = []) {
  const branches: Record<string, string> = { main: 'c0' }, commits: Record<string, Record<string, string>> = { c0: { 'README.md': 'x' } }, log: string[] = [], live: { at: string | null; files: Record<string, Record<string, string>> } = { at: null, files: {} };
  const may = (what: string) => { log.push(what); if (crash[0] === what) { crash.shift(); throw new Error('crash'); } };
  return { branches, commits, log, live,
    code: { head: async (b: string) => { if (!branches[b]) throw Object.assign(new Error('no'), { status: 404 }); return branches[b]; }, readFile: async (c: string, p: string) => commits[c][p] ?? null,
      createBranch: async (n: string, c: string) => { may('branch'); branches[n] = c; },
      commit: async (b: string, parent: string, _m: string, ch: { path: string; content: string | null }[]) => { may(`commit ${b.split('/')[0]}`); assert.equal(branches[b], parent); const id = `c${Object.keys(commits).length}`; commits[id] = { ...commits[parent], ...Object.fromEntries(ch.map((x) => [x.path, x.content!])) }; branches[b] = id; return id; } },
    shop: { live: async () => live.at, save: async (c: string, f: Record<string, string>) => { may('save'); live.files[c] = f; }, goLive: async (c: string) => { may('live'); assert.ok(live.files[c]); live.at = c; } } };
}
test('the first installation seeds main, then gets its own branch and live shop', async () => {
  const w = world(), head = await prepareShop(w.code, w.shop, 'one', files);
  assert.deepEqual(w.log, ['commit main', 'branch', 'commit shop', 'save', 'live']); assert.equal(w.live.at, head); assert.equal(w.branches['shop/one'], head);
  assert.deepEqual(w.live.files[head], { 'index.html': '<p>', 'js/a.js': 'a' }, 'tests are not published');
  await prepareShop(w.code, w.shop, 'two', files); assert.equal(w.log.filter((x) => x === 'commit main').length, 1); assert.notEqual(w.branches['shop/one'], w.branches['shop/two']);
});
test('a crash at any point is finished by the next try', async () => {
  for (const at of ['commit main', 'branch', 'commit shop', 'save', 'live']) {
    const w = world([at]); await assert.rejects(prepareShop(w.code, w.shop, 'one', files), at); const head = await prepareShop(w.code, w.shop, 'one', files);
    assert.equal(w.live.at, head, at); assert.equal(w.commits[head]['shop/index.html'], '<p>', at);
  }
});
test('a later setup never moves a live shop, and other errors are not taken for a missing branch', async () => {
  const w = world(); await prepareShop(w.code, w.shop, 'one', files); w.live.at = 'newer'; const n = w.log.length; await prepareShop(w.code, w.shop, 'one', files); assert.equal(w.live.at, 'newer'); assert.equal(w.log.length, n);
  await assert.rejects(prepareShop({ ...w.code, head: async () => { throw Object.assign(new Error('down'), { status: 500 }); } }, w.shop, 'x', files), /down/);
});
test('the packed shop is the real shop, and addresses are long and random', () => {
  assert.deepEqual(SEED, seed()); assert.match(newSlug(), /^[a-z0-9]{24}$/); assert.notEqual(newSlug(), newSlug());
});
