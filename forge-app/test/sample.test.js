const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { COMPLAINTS, addSampleData } = require('../src/sample');

function site(over = {}) {
  const desks = over.desks ?? [{ id: '4', projectKey: 'ENGS' }];
  const types = over.types ?? [{ id: '11', name: 'Pottery problem' }];
  const fields = over.fields ?? {
    11: [{ fieldId: 'summary', required: true }, { fieldId: 'description', required: false }],
  };
  const calls = [];
  const made = [];
  let posts = 0;
  const call = async (p, method, body) => {
    calls.push({ path: p, method, body });
    if (method === 'GET' && p === '/rest/servicedeskapi/servicedesk') return { values: desks };
    if (method === 'GET' && /\/requesttype$/.test(p)) return { values: types };
    const fieldMatch = method === 'GET' && p.match(/\/requesttype\/([^/]+)\/field$/);
    if (fieldMatch) return { requestTypeFields: fields[fieldMatch[1]] || [] };
    if (method === 'POST' && p === '/rest/servicedeskapi/request') {
      posts += 1;
      if (over.failAt === posts) throw new Error('connection lost');
      made.push(body);
      return { issueKey: `ENGS-${100 + posts}`, issueId: String(100 + posts) };
    }
    throw new Error(`unexpected ${method} ${p}`);
  };
  const store = new Map();
  const kvs = {
    get: async (key) => structuredClone(store.get(key)),
    set: async (key, value) => { store.set(key, structuredClone(value)); },
  };
  return { call, kvs, calls, made, store, posts: () => posts };
}

const postCalls = (s) => s.calls.filter((c) => c.method === 'POST' && c.path === '/rest/servicedeskapi/request');

test('the sample requests are well formed, two per fault (none for the tab-close basket, which cannot be proven), from ten different customers', () => {
  assert.equal(COMPLAINTS.length, 10);
  assert.equal(new Set(COMPLAINTS.map((c) => c.id)).size, 10);
  assert.equal(new Set(COMPLAINTS.map((c) => c.from)).size, 10);
  for (const c of COMPLAINTS) {
    assert.deepEqual(Object.keys(c).sort(), ['description', 'fault', 'from', 'id', 'summary']);
    assert.match(c.id, /^s\d{2}$/);
    assert.match(c.from, /^[A-Z][a-z]+ [A-Z]$/);
    assert.ok(c.summary.length > 0 && c.summary.length <= 80, `${c.id} summary length`);
    assert.ok(c.description.length >= 40 && c.description.length <= 600, `${c.id} description length`);
    assert.ok(Number.isInteger(c.fault) && c.fault >= 1 && c.fault <= 6);
    const text = `${c.summary}\n${c.description}`;
    assert.ok(!/\bbug\b/i.test(text), `${c.id} mentions the word bug`);
    assert.ok(!/\bfault\b/i.test(text), `${c.id} mentions fault`);
    assert.ok(!/\.(js|mjs|html|css|json)\b/.test(text), `${c.id} names a file`);
  }
  assert.equal(COMPLAINTS.filter((c) => c.fault === 3).length, 0, 'no tab-close basket requests');
  for (const fault of [1, 2, 4, 5, 6]) {
    const pair = COMPLAINTS.filter((c) => c.fault === fault);
    assert.equal(pair.length, 2, `fault ${fault} has two requests`);
    assert.notEqual(pair[0].from, pair[1].from);
  }
});

test('every product name, code and price quoted in COMPLAINTS comes from shop/', () => {
  const shopDir = path.join(__dirname, '..', '..', 'shop');
  const files = fs.readdirSync(shopDir, { recursive: true }).filter((f) => fs.statSync(path.join(shopDir, f)).isFile());
  const shopText = files.map((f) => fs.readFileSync(path.join(shopDir, f), 'utf8')).join('\n');
  const productSource = fs.readFileSync(path.join(shopDir, 'js', 'products.js'), 'utf8');
  const names = [...productSource.matchAll(/name: '([^']+)'/g)].map((m) => m[1]);
  const prices = [...productSource.matchAll(/price: (\d+)/g)].map((m) => Number(m[1]));
  assert.equal(names.length, 9);
  assert.equal(prices.length, 9);
  const quoted = COMPLAINTS.map((c) => `${c.summary}\n${c.description}`).join('\n');

  const quotedNames = names.filter((name) => quoted.includes(name));
  assert.ok(quotedNames.length >= 5, 'complaints quote real product names');
  for (const name of quotedNames) assert.ok(shopText.includes(name), `${name} is in shop/`);

  const money = (p) => `£${Math.floor(p / 100)}.${String(p % 100).padStart(2, '0')}`;
  const fromShop = new Set([...prices.map(money), money(395), money(4000)]);
  for (const a of prices) {
    for (const b of prices) {
      fromShop.add(money(a + b));
      fromShop.add(money(a + b + 395));
    }
  }
  const amounts = [...new Set([...quoted.matchAll(/£\d+\.\d{2}/g)].map((m) => m[0]))];
  assert.ok(amounts.length >= 5, 'complaints quote prices');
  for (const amount of amounts) assert.ok(fromShop.has(amount), `${amount} comes from the shop prices`);

  const codes = [...new Set([...quoted.matchAll(/\b[A-Z]{3,}\d{2,}\b/g)].map((m) => m[0]))];
  assert.deepEqual(codes, ['FERN10']);
  for (const code of codes) assert.ok(shopText.includes(code), `${code} is in shop/`);
});

test('the first press raises all twelve requests in order and remembers each key', async () => {
  const s = site();
  const out = await addSampleData({ call: s.call, kvs: s.kvs });
  assert.equal(out.complaints, 10);
  assert.equal(out.keys.length, 10);
  assert.equal(new Set(out.keys).size, 10);
  assert.equal(s.posts(), 10);
  const saved = await s.kvs.get('sample');
  assert.equal(Object.keys(saved).length, 10);
  const posts = postCalls(s);
  posts.forEach((p, i) => {
    const c = COMPLAINTS[i];
    assert.equal(saved[c.id], out.keys[i]);
    assert.deepEqual(Object.keys(p.body).sort(), ['requestFieldValues', 'requestTypeId', 'serviceDeskId']);
    assert.equal(p.body.serviceDeskId, 4);
    assert.equal(p.body.requestTypeId, 11);
    assert.deepEqual(Object.keys(p.body.requestFieldValues).sort(), ['description', 'summary']);
    assert.equal(p.body.requestFieldValues.summary, c.summary);
    assert.equal(p.body.requestFieldValues.description, `${c.description}\n\n- ${c.from}`);
  });
});

test('fault is never sent to Jira', async () => {
  const s = site();
  await addSampleData({ call: s.call, kvs: s.kvs });
  for (const p of postCalls(s)) {
    assert.ok(!('fault' in p.body));
    assert.ok(!('fault' in p.body.requestFieldValues));
    assert.ok(!JSON.stringify(p.body).includes('fault'));
  }
});

test('a second press creates nothing and returns the same requests', async () => {
  const s = site();
  const first = await addSampleData({ call: s.call, kvs: s.kvs });
  const before = s.posts();
  const second = await addSampleData({ call: s.call, kvs: s.kvs });
  assert.equal(s.posts(), before);
  assert.deepEqual(second, first);
  assert.equal(second.complaints, 10);
  assert.equal(Object.keys(await s.kvs.get('sample')).length, 10);
});

test('a crash after three keeps them and the next press raises the other seven only', async () => {
  const s = site({ failAt: 4 });
  await assert.rejects(addSampleData({ call: s.call, kvs: s.kvs }), /connection lost/);
  assert.equal(s.posts(), 4);
  const mid = await s.kvs.get('sample');
  assert.deepEqual(Object.keys(mid), ['s01', 's02', 's03']);
  const out = await addSampleData({ call: s.call, kvs: s.kvs });
  assert.equal(out.complaints, 10);
  assert.equal(out.keys.length, 10);
  assert.equal(new Set(out.keys).size, 10);
  assert.equal(s.posts(), 11);
  assert.deepEqual(out.keys.slice(0, 3), Object.values(mid));
  assert.equal(s.made.length, 10);
  assert.deepEqual(s.made.map((b) => b.requestFieldValues.summary), COMPLAINTS.map((c) => c.summary));
  const saved = await s.kvs.get('sample');
  assert.equal(Object.keys(saved).length, 10);
  for (const c of COMPLAINTS) assert.ok(saved[c.id]);
});

test('a stored desk is used and only the first usable request type is taken', async () => {
  const s = site({
    types: [{ id: '11' }, { id: '12' }, { id: '13' }],
    fields: {
      11: [{ fieldId: 'summary', required: true }, { fieldId: 'priority', required: true }],
      12: [{ fieldId: 'summary', required: true }, { fieldId: 'description', required: true }, { fieldId: 'attachment', required: false }],
      13: [{ fieldId: 'summary', required: true }, { fieldId: 'description', required: false }],
    },
  });
  await s.kvs.set('desk', 7);
  const out = await addSampleData({ call: s.call, kvs: s.kvs });
  assert.equal(out.complaints, 10);
  assert.ok(!s.calls.some((c) => c.path === '/rest/servicedeskapi/servicedesk'));
  assert.ok(s.calls.some((c) => c.path === '/rest/servicedeskapi/servicedesk/7/requesttype'));
  assert.ok(postCalls(s).every((p) => p.body.serviceDeskId === 7 && p.body.requestTypeId === 12));
});

test('no service desk fails with the plain message and raises nothing', async () => {
  const s = site({ desks: [] });
  await assert.rejects(addSampleData({ call: s.call, kvs: s.kvs }), {
    message: 'This site has no service space yet. In Jira, create a space with a Service management template (any name), then press Add sample complaints again.',
  });
  assert.equal(s.posts(), 0);
});

test('no usable request type fails plainly and raises nothing', async () => {
  const none = site({
    types: [{ id: '11' }],
    fields: { 11: [{ fieldId: 'summary', required: true }, { fieldId: 'priority', required: true }] },
  });
  await assert.rejects(addSampleData({ call: none.call, kvs: none.kvs }), /no request type/);
  assert.equal(none.posts(), 0);
  const empty = site({ types: [] });
  await assert.rejects(addSampleData({ call: empty.call, kvs: empty.kvs }), /no request type/);
  assert.equal(empty.posts(), 0);
});

test('a non-numeric desk or request type ID is refused before it reaches a path', async () => {
  const badDesk = site();
  await badDesk.kvs.set('desk', '4x/../admin');
  await assert.rejects(addSampleData({ call: badDesk.call, kvs: badDesk.kvs }), /service desk ID must be a number/);
  assert.equal(badDesk.calls.length, 0);

  const badList = site({ desks: [{ id: '../../x' }] });
  await assert.rejects(addSampleData({ call: badList.call, kvs: badList.kvs }), /service desk ID must be a number/);
  assert.deepEqual(badList.calls.map((c) => c.path), ['/rest/servicedeskapi/servicedesk']);

  const badType = site({ types: [{ id: '11;drop' }] });
  await assert.rejects(addSampleData({ call: badType.call, kvs: badType.kvs }), /request type ID must be a number/);
  for (const c of badType.calls) assert.ok(!c.path.includes('drop'));
});

test('limit raises at most that many and a later press continues', async () => {
  const s = site();
  const first = await addSampleData({ call: s.call, kvs: s.kvs, limit: 3 });
  assert.equal(first.complaints, 3);
  assert.equal(first.keys.length, 3);
  assert.equal(s.posts(), 3);
  const rest = await addSampleData({ call: s.call, kvs: s.kvs });
  assert.equal(rest.complaints, 10);
  assert.equal(rest.keys.length, 10);
  assert.equal(s.posts(), 10);
  assert.deepEqual(rest.keys.slice(0, 3), first.keys);
});
