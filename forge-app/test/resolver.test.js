const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const resolver = require('../src/resolver');
const { askWith, OFFLINE } = require('../src/front');

// Read the Api keys straight from the contract, so a key added there and not here fails.
function apiKeys() {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'contracts', 'api.ts'), 'utf8');
  const block = source.match(/export interface Api \{([\s\S]*?)\n\}/);
  assert.ok(block, 'Api interface found in contracts/api.ts');
  return [...block[1].matchAll(/^\s*([A-Za-z0-9_]+)\s*:/gm)].map((m) => m[1]);
}

function harness(remote) {
  const sent = [];
  const ask = (name, payload) => {
    sent.push({ name, payload });
    return askWith(remote, name, payload);
  };
  return { sent, ...resolver.create(ask) };
}
const okRemote = async (remoteKey, options) => {
  const body = JSON.parse(options.body);
  return { ok: true, json: async () => ({ ok: true, data: { name: body.name, payload: body.payload } }) };
};

test('the resolver has exactly the keys of Api', () => {
  const keys = apiKeys();
  assert.deepEqual(Object.keys(resolver.calls).sort(), [...keys].sort());
  assert.deepEqual(Object.keys(resolver.API).sort(), [...keys].sort());
  for (const key of keys) assert.equal(typeof resolver.calls[key], 'function');
});

test('a good call reaches the front door with only its declared fields', async () => {
  const h = harness(async (remote, options) => {
    assert.equal(remote, 'front-door');
    assert.equal(options.path, '/forge/api');
    assert.equal(options.method, 'POST');
    h.seen = JSON.parse(options.body);
    return { ok: true, json: async () => ({ ok: true, data: [{ id: 'r1' }] }) };
  });
  const reply = await h.calls.getRun({ payload: { runId: 'r1', accountId: 'secret', issueKey: 'ENGS-1' } });
  assert.deepEqual(h.seen, { name: 'getRun', payload: { runId: 'r1' } });
  assert.deepEqual(reply, { ok: true, data: [{ id: 'r1' }] });
});

test('a call with no fields accepts an empty payload and drops extras', async () => {
  const h = harness(okRemote);
  assert.deepEqual(await h.calls.getOverview({ payload: { accountId: 'secret' } }), { ok: true, data: { name: 'getOverview', payload: {} } });
  assert.deepEqual(await h.calls.listRuns({}), { ok: true, data: { name: 'listRuns', payload: {} } });
  assert.deepEqual(await h.calls.startRun({ payload: undefined }), { ok: true, data: { name: 'startRun', payload: {} } });
});

test('wrong types and missing fields are refused in plain words before any call', async () => {
  const h = harness(okRemote);
  const bad = [
    ['getRun', {}],
    ['getRun', { runId: 42 }],
    ['getRun', { runId: '' }],
    ['getRun', { runId: '   ' }],
    ['getRun', 'not an object'],
    ['getRun', ['r1']],
    ['stopRun', { runId: null }],
    ['breakIt', {}],
    ['breakIt', { runId: true }],
    ['badRelease', {}],
    ['badRelease', { runId: 42 }],
    ['badRelease', { runId: '' }],
    ['badRelease', { runId: '   ' }],
    ['getWhy', { runId: { id: 'r1' } }],
    ['getContext', {}],
    ['getContext', { runId: 42 }],
    ['answerCard', { cardId: 'c1', choiceId: 'yes' }],
    ['answerCard', { cardId: 1, choiceId: 'yes', commit: null }],
    ['answerCard', { cardId: 'c1', choiceId: 2, commit: null }],
    ['answerCard', { cardId: 'c1', choiceId: 'yes', commit: 123 }],
  ];
  for (const [name, payload] of bad) {
    const reply = await h.calls[name]({ payload });
    assert.equal(reply.ok, false, `${name} should refuse ${JSON.stringify(payload)}`);
    assert.equal(reply.error.code, 'bad-request');
    assert.equal(typeof reply.error.message, 'string');
    assert.match(reply.error.message, /^[A-Z][^_]*[.!]$/, `plain words: ${reply.error.message}`);
  }
  assert.equal(h.sent.length, 0, 'no bad payload reached the front door');
});

test('both judge buttons forward only their run id', async () => {
  const h = harness(okRemote);
  for (const name of ['breakIt', 'badRelease']) {
    const reply = await h.calls[name]({ payload: { runId: 'r9', accountId: 'secret', commit: 'abc' } });
    assert.deepEqual(reply, { ok: true, data: { name, payload: { runId: 'r9' } } });
  }
  assert.deepEqual(h.sent, [
    { name: 'breakIt', payload: { runId: 'r9' } },
    { name: 'badRelease', payload: { runId: 'r9' } },
  ]);
});

test('a null commit is allowed for a card answer', async () => {
  const h = harness(okRemote);
  const reply = await h.calls.answerCard({ payload: { cardId: 'c1', choiceId: 'ship', commit: null, accountId: 'x' } });
  assert.deepEqual(reply, { ok: true, data: { name: 'answerCard', payload: { cardId: 'c1', choiceId: 'ship', commit: null } } });
});

test('a refusal from the front door keeps its plain message', async () => {
  const h = harness(async () => ({ ok: true, json: async () => ({ ok: false, error: { code: 'rate-limited', message: 'Durga is busy today. Try again tomorrow.' } }) }));
  assert.deepEqual(await h.calls.startRun({ payload: {} }), { ok: false, error: { code: 'rate-limited', message: 'Durga is busy today. Try again tomorrow.' } });
});

test('an offline front door, a bad status, odd JSON and a thrown error all become the offline reply', async () => {
  const cases = [
    async () => ({ ok: false, status: 503 }),
    async () => ({ ok: true, json: async () => ({ ok: true }) }),
    async () => ({ ok: true, json: async () => 'hello' }),
    async () => ({ ok: true, json: async () => { throw new Error('not json'); } }),
    async () => { throw new Error('network down'); },
    async () => null,
  ];
  for (const remote of cases) {
    const h = harness(remote);
    assert.deepEqual(await h.calls.getMemory({ payload: {} }), OFFLINE);
  }
  assert.equal(OFFLINE.error.message, 'Durga did not answer. Please try again.');
});

test('calls the app does itself never reach the front door', async () => {
  const { create } = require('../src/resolver');
  const sent = [];
  const { calls } = create(async (n) => { sent.push(n); return { ok: true, data: 'door' }; }, { addSampleData: async () => ({ ok: true, data: { complaints: 12 } }) });
  assert.deepEqual(await calls.addSampleData({ payload: {} }), { ok: true, data: { complaints: 12 } });
  assert.deepEqual(await calls.listRuns({ payload: {} }), { ok: true, data: 'door' });
  assert.deepEqual(sent, ['listRuns']);
});

test('getContext asks for the run first, then uses its ticket keys', async () => {
  const sent = [];
  const graphCalls = [];
  const ask = async (name, payload) => {
    sent.push({ name, payload });
    return { ok: true, data: { id: 'r1', issueKey: 'D-2', complaints: [{ issueKey: 'D-1' }, { issueKey: 'D-1' }] } };
  };
  const context = { owner: { accountId: 'acc-1', name: 'Asha' }, teams: [{ id: 't1', name: 'Core' }], goals: [], available: true, reason: null };
  const { calls } = resolver.create(ask, null, {
    contextFor: async (input) => { graphCalls.push(input); return context; },
  });
  const reply = await calls.getContext({
    payload: { runId: 'r1', accountId: 'secret-ticket-text' },
    context: { accountId: 'acc-1', cloudId: 'cloud-1' },
  });
  assert.deepEqual(sent, [{ name: 'getRun', payload: { runId: 'r1' } }]);
  assert.deepEqual(graphCalls, [{ issueKeys: ['D-1', 'D-2'], accountId: 'acc-1', cloudId: 'cloud-1' }]);
  assert.deepEqual(reply, { ok: true, data: context });
});

test('getContext with no cloud id in context still passes only issue keys and account', async () => {
  const graphCalls = [];
  const ask = async () => ({ ok: true, data: { id: 'r1', issueKey: null, complaints: [{ issueKey: 'D-9' }] } });
  const { calls } = resolver.create(ask, null, {
    contextFor: async (input) => { graphCalls.push(input); return { owner: null, teams: [], goals: [], available: true, reason: null }; },
  });
  const reply = await calls.getContext({ payload: { runId: 'r1' }, context: { accountId: 'acc-2' } });
  assert.equal(reply.ok, true);
  assert.deepEqual(graphCalls, [{ issueKeys: ['D-9'], accountId: 'acc-2' }]);
});

test('getContext gives the same hidden answer and does not read graph context for a hidden run', async () => {
  const hidden = { ok: false, error: { code: 'hidden', message: 'You cannot see the requests behind this run, so it is hidden.' } };
  let graphCalled = false;
  const sent = [];
  const { calls } = resolver.create(
    async (name, payload) => { sent.push({ name, payload }); return hidden; },
    null,
    { contextFor: async () => { graphCalled = true; return { owner: null, teams: [], goals: [], available: true, reason: null }; } },
  );
  const reply = await calls.getContext({ payload: { runId: 'hidden-run' }, context: { accountId: 'acc-3', cloudId: 'cloud-1' } });
  assert.deepEqual(reply, hidden);
  assert.deepEqual(sent, [{ name: 'getRun', payload: { runId: 'hidden-run' } }]);
  assert.equal(graphCalled, false);
});

test('getContext refuses a bad run id before any call', async () => {
  const sent = [];
  const { calls } = resolver.create(async (name, payload) => { sent.push({ name, payload }); return { ok: true, data: null }; });
  for (const payload of [{}, { runId: 42 }, { runId: '' }, { runId: '   ' }, { runId: null }]) {
    const reply = await calls.getContext({ payload });
    assert.equal(reply.ok, false);
    assert.equal(reply.error.code, 'bad-request');
  }
  assert.equal(sent.length, 0);
});
