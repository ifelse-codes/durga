const test = require('node:test');
const assert = require('node:assert/strict');
const { handbook, publish } = require('../src/page');

const entry = (o) => ({ id: 'e1', kind: 'decision', title: 't', body: 'b', at: '2026-12-20T09:00:00.000Z', runId: 'r1', department: 'product', links: [], ...o });
const run = (o) => ({ id: 'r1', installationId: 'i', number: 1, title: 'Run 1', stage: 'done', status: 'done', attempt: 1, issueKey: null, startedBy: 'u', startedAt: '', updatedAt: '', complaints: [], problems: [], chosenProblemId: null, requirements: [], allowedFiles: [], testsSha: null, branch: null, commit: null, pullRequestUrl: null, handoffs: [], proofs: [], reviews: [], security: [], cards: [], releases: [], links: [], recorded: false, blockedReason: null, ...o });

const kvsStore = () => { const m = new Map(); return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); } }; };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('handbook returns the fixed title and a storage-format body', () => {
  const out = handbook({ entries: [], runs: [], updatedAt: '2026-12-20T09:00:00.000Z' });
  assert.equal(out.title, 'Durga company handbook');
  assert.equal(typeof out.body, 'string');
  assert.ok(out.body.includes('<h1>What Durga has shipped</h1>'));
  assert.ok(out.body.includes('<h1>Decisions</h1><p>None yet.</p>'), 'an empty Decisions section says None yet');
  assert.ok(out.body.includes('<h1>Lessons</h1><p>None yet.</p>'), 'an empty Lessons section says None yet');
});

test('handbook escapes HTML and quotes in titles and bodies', () => {
  const out = handbook({
    entries: [entry({ title: 'A <b>bold</b> & "quoted" decision', body: 'He said "hi" & ran <script>alert(1)</script>' })],
    runs: [run({ title: 'Run <i>one</i> & "x"', releases: [{ commit: 'a'.repeat(40), previousCommit: null, liveAt: '', undoneAt: null, undoReason: null }] })],
    updatedAt: '2026-12-20T09:00:00.000Z',
  });
  assert.ok(out.body.includes('&lt;b&gt;bold&lt;/b&gt;'));
  assert.ok(out.body.includes('&quot;quoted&quot;'));
  assert.ok(out.body.includes('&amp;'));
  assert.ok(out.body.includes('&lt;i&gt;one&lt;/i&gt;'));
  assert.ok(!out.body.includes('<script>'), 'raw HTML must never survive');
});

test('handbook never renders a non-https link', () => {
  const out = handbook({
    entries: [entry({ links: [{ product: 'jira', label: 'bad', url: 'javascript:alert(1)' }] })],
    runs: [run({ pullRequestUrl: 'javascript:alert(2)', links: [{ product: 'jira', label: 'bad', url: 'javascript:alert(3)' }], releases: [{ commit: 'a'.repeat(40), previousCommit: null, liveAt: '', undoneAt: null, undoReason: null }] })],
    updatedAt: '2026-12-20T09:00:00.000Z',
  });
  assert.ok(!out.body.includes('javascript:'));
  assert.ok(!out.body.includes('href="javascript:'));
  assert.ok(!out.body.includes('bad'));
});

test('handbook lists shipped runs with https proof links', () => {
  const out = handbook({
    entries: [],
    runs: [run({ number: 3, title: 'Codes fixed', releases: [{ commit: 'a'.repeat(40), previousCommit: null, liveAt: '', undoneAt: null, undoReason: null }], pullRequestUrl: 'https://bitbucket.org/w/r/pull-requests/1', proofs: [{ commit: 'a'.repeat(40), attempt: 1, verdict: 'passed', checks: [], pramanVersion: 'v', workshopUrl: 'https://github.com/x/actions/runs/1', buildSeconds: 1, beforeVideoUrl: null, afterVideoUrl: null, provedAt: '' }] })],
    updatedAt: '2026-12-20T09:00:00.000Z',
  });
  assert.ok(out.body.includes('href="https://bitbucket.org/w/r/pull-requests/1"'));
  assert.ok(out.body.includes('href="https://github.com/x/actions/runs/1"'));
  assert.ok(out.body.includes('Run 3: Codes fixed'));
});

test('publish creates the page once and remembers its id and version', async () => {
  const kvs = kvsStore();
  const calls = [];
  const requestConfluence = async (path, init) => { calls.push([path, init]); return json(200, { id: 'p1', version: { number: 1 } }); };
  const page = { title: 'Durga company handbook', body: '<p>x</p>' };
  const out = await publish({ requestConfluence, kvs, spaceId: 'space1', page });
  assert.deepEqual(out, { id: 'p1', version: 1 });
  assert.deepEqual(await kvs.get('durga-handbook:space1'), { id: 'p1', version: 1 });
  assert.equal(calls[0][0], '/wiki/api/v2/pages');
  const sent = JSON.parse(calls[0][1].body);
  assert.equal(sent.spaceId, 'space1');
  assert.equal(sent.title, 'Durga company handbook');
  assert.equal(sent.body.representation, 'storage');
});

test('publish updates the page with the next version number', async () => {
  const kvs = kvsStore();
  await kvs.set('durga-handbook:space1', { id: 'p1', version: 3 });
  const calls = [];
  const requestConfluence = async (path, init) => { calls.push([path, init]); return json(200, { id: 'p1', version: { number: 4 } }); };
  const out = await publish({ requestConfluence, kvs, spaceId: 'space1', page: { title: 't', body: 'b' } });
  assert.deepEqual(out, { id: 'p1', version: 4 });
  assert.equal(calls[0][0], '/wiki/api/v2/pages/p1');
  assert.equal(JSON.parse(calls[0][1].body).version.number, 4);
});

test('publish makes a new page when the old one was deleted', async () => {
  const kvs = kvsStore();
  await kvs.set('durga-handbook:space1', { id: 'p1', version: 2 });
  const calls = [];
  const requestConfluence = async (path, init) => {
    calls.push([path, init]);
    return init.method === 'PUT' ? json(404, {}) : json(200, { id: 'p2', version: { number: 1 } });
  };
  const out = await publish({ requestConfluence, kvs, spaceId: 'space1', page: { title: 't', body: 'b' } });
  assert.deepEqual(out, { id: 'p2', version: 1 });
  assert.deepEqual(await kvs.get('durga-handbook:space1'), { id: 'p2', version: 1 });
  assert.deepEqual(calls.map((c) => c[0]), ['/wiki/api/v2/pages/p1', '/wiki/api/v2/pages']);
});

test('publish reads again and retries once on a version conflict', async () => {
  const kvs = kvsStore();
  await kvs.set('durga-handbook:space1', { id: 'p1', version: 1 });
  const calls = [];
  let putCount = 0;
  const requestConfluence = async (path, init) => {
    calls.push([path, init]);
    if (init.method === 'PUT') { putCount += 1; return putCount === 1 ? json(409, {}) : json(200, { id: 'p1', version: { number: 6 } }); }
    if (init.method === 'GET') return json(200, { id: 'p1', version: { number: 5 } });
    return json(200, { id: 'p1', version: { number: 1 } });
  };
  const out = await publish({ requestConfluence, kvs, spaceId: 'space1', page: { title: 't', body: 'b' } });
  assert.deepEqual(out, { id: 'p1', version: 6 });
  assert.equal(JSON.parse(calls[0][1].body).version.number, 2, 'first attempt uses the next number');
  assert.equal(calls[1][0], '/wiki/api/v2/pages/p1');
  assert.equal(calls[1][1].method, 'GET');
  assert.equal(JSON.parse(calls[2][1].body).version.number, 6, 'retry uses the fresh number');
  assert.deepEqual(await kvs.get('durga-handbook:space1'), { id: 'p1', version: 6 });
});

test('publish updates the page it created last time instead of making a second one', async () => {
  const kvs = kvsStore();
  const calls = [];
  const requestConfluence = async (path, init) => {
    calls.push([path, init]);
    return json(200, init.method === 'POST' ? { id: 'p1', version: { number: 1 } } : { id: 'p1', version: { number: 2 } });
  };
  await publish({ requestConfluence, kvs, spaceId: 'space1', page: { title: 't', body: 'one' } });
  const out = await publish({ requestConfluence, kvs, spaceId: 'space1', page: { title: 't', body: 'two' } });
  assert.deepEqual(out, { id: 'p1', version: 2 });
  assert.deepEqual(calls.map((c) => [c[0], c[1].method]), [['/wiki/api/v2/pages', 'POST'], ['/wiki/api/v2/pages/p1', 'PUT']]);
});

test('publish throws and remembers nothing when Confluence refuses to create the page', async () => {
  const kvs = kvsStore();
  const requestConfluence = async () => json(400, { message: 'not allowed' });
  await assert.rejects(() => publish({ requestConfluence, kvs, spaceId: 'space1', page: { title: 't', body: 'b' } }), /refused the new page \(400\)/);
  assert.equal(await kvs.get('durga-handbook:space1'), undefined);
});
