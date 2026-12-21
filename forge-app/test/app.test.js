const test = require('node:test'), assert = require('node:assert/strict'), { handle, sign } = require('../src/writes'), { connect } = require('../src/connect');
const NOW = 1_000_000, SECRET = 's'.repeat(64);
function setup({ crash = false, found = null } = {}) {
  const store = new Map(), done = [];
  const a = { createIssue: async (d, m) => { done.push(['issue', d.title, m]); if (crash) { crash = false; throw new Error('lost'); } return { issueKey: 'DUR-1', url: 'u' }; }, findIssue: async () => { done.push(['find']); return found; }, reply: async (k, t) => { done.push(['reply', k, t]); return { ok: true }; }, findReply: async () => null };
  const kvs = { get: async (k) => store.get(k), set: async (k, v) => { store.set(k, v); } };
  const send = (m, o = {}) => { const body = o.body ?? JSON.stringify({ expiresAt: NOW + 60_000, ...m }); return handle({ body, headers: { 'X-Durga-Signature': [o.signature ?? sign(o.secret ?? SECRET, body)] } }, { secret: async () => ('stored' in o ? o.stored : SECRET), kvs, atlassian: a, now: () => NOW }); };
  return { send, done };
}
const issue = { kind: 'create-issue', key: 'issue:r1', data: { title: 'T', spec: { title: 'T', summary: 's', requirements: [{ id: 'R1', when: 'a', then: 'b' }] }, complaints: [{ issueKey: 'ENGS-1' }] } }, say = { kind: 'reply', key: 'reply:r1:ENGS-1', data: { issueKey: 'ENGS-1', text: 'Hello' } };
test('a signed write happens once, and a repeat gets the same answer', async () => {
  const { send, done } = setup(), one = await send(issue), two = await send(issue); assert.equal(one.statusCode, 200); assert.deepEqual(JSON.parse(two.body), { issueKey: 'DUR-1', url: 'u' }); assert.equal(done.length, 1);
  await send(say); await send(say); assert.deepEqual(done[1], ['reply', 'ENGS-1', 'Hello']); assert.equal(done.length, 2);
});
test('unsigned, changed, wrongly signed, old and far-future requests do nothing', async () => {
  const { send, done } = setup(), good = JSON.stringify({ ...say, expiresAt: NOW + 60_000 });
  for (const [m, o] of [[say, { signature: '' }], [say, { secret: 'x'.repeat(64) }], [say, { stored: undefined }], [say, { body: good.replace('Hello', 'Hacked'), signature: sign(SECRET, good) }], [{ ...say, expiresAt: NOW }], [{ ...say, expiresAt: NOW + 3_600_000 }], [{ ...say, expiresAt: 'x' }]]) assert.equal((await send(m, o)).statusCode, 401);
  assert.equal(done.length, 0);
});
test('unknown kinds and bad data are refused', async () => {
  const { send, done } = setup();
  for (const m of [{ ...say, kind: 'delete' }, { ...say, kind: 'constructor' }, { ...say, key: '' }, { ...say, data: { issueKey: '../x', text: 'a' } }, { ...say, data: { issueKey: 'A-1', text: '' } }, { ...issue, data: { title: 'T' } }]) assert.equal((await send(m)).statusCode, 400);
  assert.equal((await send(null, { body: '{' })).statusCode, 400); assert.equal(done.length, 0);
});
test('after a lost answer it looks in Jira before writing again', async () => {
  const a = setup({ crash: true, found: { issueKey: 'DUR-9', url: 'u' } }); await assert.rejects(a.send(issue)); assert.equal(JSON.parse((await a.send(issue)).body).issueKey, 'DUR-9'); assert.equal(a.done.filter((x) => x[0] === 'issue').length, 1);
  const b = setup({ crash: true }); await assert.rejects(b.send(issue)); assert.equal((await b.send(issue)).statusCode, 200); assert.equal(b.done.filter((x) => x[0] === 'issue').length, 2);
});
test('connecting keeps the secret, and a refusal keeps nothing', async () => {
  const kept = [], k = { setSecret: async (...a) => kept.push(a) }, w = { getUrl: async (n) => `url/${n}` }; let sent;
  const r = await connect({ kvs: k, webTrigger: w, invokeRemote: async (remote, o) => { sent = [remote, o.path, JSON.parse(o.body)]; return { ok: true, json: async () => ({ secret: SECRET, ready: true }) }; } });
  assert.deepEqual(sent, ['front-door', '/forge/connect', { url: 'url/writes' }]); assert.deepEqual(kept, [['front-door', SECRET]]); assert.equal(r.ready, true);
  await assert.rejects(connect({ kvs: k, webTrigger: w, invokeRemote: async () => ({ ok: false, status: 403 }) }), /403/); await assert.rejects(connect({ kvs: k, webTrigger: w, invokeRemote: async () => ({ ok: true, json: async () => ({}) }) })); assert.equal(kept.length, 1);
});
