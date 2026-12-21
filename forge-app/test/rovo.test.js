const test = require('node:test');
const assert = require('node:assert/strict');
const rovo = require('../src/rovo');
const { askWith, OFFLINE } = require('../src/front');

const FORBIDDEN = ['answerCard', 'startRun', 'stopRun', 'breakIt', 'badRelease', 'addSampleData'];

function harness(remote) {
  const calls = [];
  const ask = (name, payload) => {
    calls.push({ name, payload });
    return askWith(remote, name, payload);
  };
  return { calls, ...rovo.create(ask) };
}
const answering = (data) => async () => ({ ok: true, json: async () => ({ ok: true, data }) });
const byName = (map, fallback = null) => async (_remote, request) => {
  const name = request && request.body ? JSON.parse(request.body).name : '';
  return {
    ok: true,
    json: async () => ({ ok: true, data: Object.prototype.hasOwnProperty.call(map, name) ? map[name] : fallback }),
  };
};
const broken = async () => { throw new Error('network down'); };

test('workingOn: normal', async () => {
  const h = harness(answering({
    current: {
      number: 7, title: 'Fix the login button', stage: 'code', status: 'running', issueKey: 'ENGS-30',
      pullRequestUrl: 'https://bitbucket.org/team/shop/pull-requests/1',
      links: [{ product: 'loom', label: 'Film', url: 'https://www.loom.com/share/abc' }],
    },
    recent: [], limits: {}, sampleDataReady: false, shop: null, breakIt: { enabled: true, reason: '' }, badRelease: { enabled: true, reason: '' },
  }));
  const out = await h.workingOn();
  assert.equal(typeof out, 'string');
  assert.match(out, /run #7/);
  assert.match(out, /Fix the login button/);
  assert.match(out, /Stage: code\. Status: running\./);
  assert.match(out, /ENGS-30/);
  assert.match(out, /https:\/\/bitbucket\.org\/team\/shop\/pull-requests\/1/);
  assert.match(out, /https:\/\/www\.loom\.com\/share\/abc/);
  assert.deepEqual(h.calls.map((c) => c.name), ['getOverview']);
  assert.deepEqual(h.calls[0].payload, {});
});

test('workingOn: empty', async () => {
  const h = harness(answering({ current: null, recent: [], limits: {}, sampleDataReady: false, shop: null, breakIt: { enabled: false, reason: '' }, badRelease: { enabled: false, reason: '' } }));
  const out = await h.workingOn();
  assert.match(out, /not working on anything right now/i);
});

test('whyShipped: normal, with a run id', async () => {
  const h = harness(byName({
    getOverview: {
      current: null,
      recent: [{ id: 'run-1', number: 12, title: 'Fix the login button', stage: 'ship', status: 'done', tickets: ['ENGS-30'] }],
      limits: {}, sampleDataReady: false, shop: null, breakIt: { enabled: true, reason: '' }, badRelease: { enabled: true, reason: '' },
    },
    getWhy: [
      { label: 'Proof passed', detail: 'All checks passed on the new build.', at: '2026-12-20T10:00:00Z', link: { product: 'jira', label: 'Ticket', url: 'https://site.atlassian.net/browse/ENGS-30' } },
    ],
  }));
  const out = await h.whyShipped({ runId: 'run-1', context: { accountId: 'secret' } });
  assert.ok(out.startsWith('Run #12: Fix the login button.'), out);
  assert.match(out, /Proof passed/);
  assert.match(out, /All checks passed/);
  assert.match(out, /https:\/\/site\.atlassian\.net\/browse\/ENGS-30/);
  assert.deepEqual(h.calls, [
    { name: 'getOverview', payload: {} },
    { name: 'getWhy', payload: { runId: 'run-1' } },
  ]);
});

test('whyShipped: without a run id, explains the newest done run', async () => {
  const h = harness(byName({
    getOverview: {
      current: { id: 'run-2', number: 13, title: 'Still building', stage: 'build', status: 'running' },
      recent: [
        { id: 'run-2', number: 13, title: 'Still building', status: 'running' },
        { id: 'run-1', number: 12, title: 'Fix the login button', status: 'done' },
        { id: 'run-0', number: 11, title: 'Older shipped run', status: 'done' },
      ],
    },
    getWhy: [{ label: 'Proof passed', detail: 'All checks passed.', link: { label: 'Ticket', url: 'https://site.atlassian.net/browse/ENGS-30' } }],
  }));
  const out = await h.whyShipped({});
  assert.ok(out.startsWith('Run #12: Fix the login button.'), out);
  assert.match(out, /Proof passed/);
  assert.deepEqual(h.calls, [
    { name: 'getOverview', payload: {} },
    { name: 'getWhy', payload: { runId: 'run-1' } },
  ]);
});

test('whyShipped: without a run id and nothing shipped yet', async () => {
  const h = harness(byName({
    getOverview: {
      current: null,
      recent: [{ id: 'run-2', number: 13, title: 'Still building', status: 'running' }],
    },
  }));
  const out = await h.whyShipped({});
  assert.match(out, /nothing has shipped yet/i);
  assert.deepEqual(h.calls, [{ name: 'getOverview', payload: {} }]);
  const empty = harness(byName({ getOverview: { current: null, recent: [] } }));
  assert.match(await empty.whyShipped({}), /nothing has shipped yet/i);
});

test('whyShipped: empty reasons', async () => {
  const h = harness(byName({
    getOverview: { current: null, recent: [{ id: 'run-1', number: 12, title: 'Fix the login button', status: 'done' }] },
    getWhy: [],
  }));
  const out = await h.whyShipped({ runId: 'run-1' });
  assert.ok(out.startsWith('Run #12: Fix the login button.'), out);
  assert.match(out, /no reason recorded/i);
});

test('whyShipped: only https links are shown', async () => {
  const h = harness(byName({
    getOverview: { current: null, recent: [{ id: 'run-1', number: 12, title: 'Fix the login button', status: 'done' }] },
    getWhy: [
      { label: 'Proof passed', detail: 'Checks passed.', link: { label: 'Bad', url: 'http://example.com/insecure' } },
      { label: 'Shipped', detail: 'Deployed.', link: { label: 'Good', url: 'https://example.com/safe' } },
    ],
  }));
  const out = await h.whyShipped({ runId: 'run-1' });
  assert.doesNotMatch(out, /http:\/\//);
  assert.doesNotMatch(out, /insecure/);
  assert.match(out, /https:\/\/example\.com\/safe/);
});

test('learned: normal', async () => {
  const h = harness(answering([
    { id: 'm1', kind: 'lesson', title: 'Small changes ship faster', body: 'Keep every change to one problem.', at: '2026-12-20T10:00:00Z', runId: 'run-1', department: 'engineering', links: [{ product: 'confluence', label: 'Notes', url: 'https://site.atlassian.net/wiki/x' }] },
  ]));
  const out = await h.learned();
  assert.match(out, /What Durga has learned/);
  assert.match(out, /Small changes ship faster/);
  assert.match(out, /one problem/);
  assert.match(out, /https:\/\/site\.atlassian\.net\/wiki\/x/);
  assert.deepEqual(h.calls.map((c) => c.name), ['getMemory']);
});

test('learned: empty', async () => {
  const out = await harness(answering([])).learned();
  assert.match(out, /not recorded any lessons/i);
});

test('cost: normal', async () => {
  const h = harness(answering({
    rows: [{ runId: 'run-3', number: 3, title: 'Fix the cart', aiUsd: 0.12, buildMinutes: 2.5, inputTokens: 1000, outputTokens: 500, at: '2026-12-20T10:00:00Z' }],
    limits: { runsToday: 1, runsPerDay: 5, aiUsdToday: 0.12, aiUsdPerDay: 5, cardsToday: 0, cardsPerDay: 10 },
  }));
  const out = await h.cost();
  assert.match(out, /\$0\.12/);
  assert.match(out, /Run #3 Fix the cart/);
  assert.match(out, /1 of 5 runs/);
  assert.deepEqual(h.calls.map((c) => c.name), ['getCosts']);
});

test('cost: empty', async () => {
  const out = await harness(answering({ rows: [], limits: { runsToday: 0, runsPerDay: 5, aiUsdToday: 0, aiUsdPerDay: 5, cardsToday: 0, cardsPerDay: 10 } })).cost();
  assert.match(out, /No run costs have been recorded yet/);
});

test('cost: seven rows newest first shows the five newest', async () => {
  const rows = [7, 6, 5, 4, 3, 2, 1].map((n) => ({
    runId: `run-${n}`, number: n, title: `Run title ${n}`, aiUsd: 0.1, buildMinutes: 1, inputTokens: 100, outputTokens: 50,
  }));
  const out = await harness(answering({ rows, limits: {} })).cost();
  for (const n of [7, 6, 5, 4, 3]) assert.match(out, new RegExp(`Run #${n} Run title ${n}`));
  for (const n of [2, 1]) assert.doesNotMatch(out, new RegExp(`Run #${n} `));
  assert.ok(out.indexOf('Run #7 ') < out.indexOf('Run #6 '), 'newest is listed first');
});

test('workingOn: only https links are shown', async () => {
  const h = harness(answering({
    current: {
      number: 7, title: 'Fix the login button', stage: 'code', status: 'running', issueKey: 'ENGS-30',
      pullRequestUrl: 'http://bitbucket.org/team/shop/pull-requests/1',
      links: [{ product: 'loom', label: 'Film', url: 'http://www.loom.com/share/abc' }],
    },
    recent: [], limits: {}, sampleDataReady: false, shop: null, breakIt: { enabled: true, reason: '' }, badRelease: { enabled: true, reason: '' },
  }));
  const out = await h.workingOn();
  assert.doesNotMatch(out, /http:\/\//);
  assert.doesNotMatch(out, /Pull request/);
  assert.doesNotMatch(out, /Film/);
});

test('each tool is offline in plain words when the front door fails', async () => {
  const h = harness(broken);
  for (const call of [h.workingOn(), h.whyShipped({ runId: 'run-1' }), h.learned(), h.cost()]) {
    assert.equal(await call, OFFLINE.error.message);
  }
  const refused = harness(async () => ({ ok: true, json: async () => ({ ok: false, error: { code: 'not-found', message: 'That run is not here.' } }) }));
  assert.equal(await refused.whyShipped({ runId: 'gone' }), 'That run is not here.');
});

test('no Rovo tool ever calls a write key, and only read keys are used', async () => {
  const allNames = new Set();
  const normal = harness(answering({
    current: { number: 1, title: 'T', stage: 'intake', status: 'done', issueKey: 'A-1', pullRequestUrl: null, links: [] },
    rows: [], limits: {}, steps: [],
  }));
  const results = await Promise.all([
    normal.workingOn(), normal.whyShipped({ runId: 'r' }), normal.learned(), normal.cost(),
  ]);
  // Empty answers must still be text, never undefined.
  for (const r of results) assert.equal(typeof r, 'string');
  for (const c of normal.calls) allNames.add(c.name);
  assert.ok([...allNames].every((name) => rovo.READS.has(name)), `read only: ${[...allNames]}`);
  for (const bad of FORBIDDEN) {
    assert.equal(allNames.has(bad), false, `${bad} was called`);
    assert.equal(rovo.READS.has(bad), false, `${bad} is in READS`);
  }
});
