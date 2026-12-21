// Runs against the real local Workers runtime. Usage: node test/runtime.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { callbackKey, mintToken, signCallback, signFilm } from '../src/jobs.ts';
import { MAX_FILM_BYTES } from '../src/films.ts';
import { readFileSync as readCap } from 'node:fs';
// installation.ts needs the Workers runtime, so the cap is read from its source.
const RUNS_PER_DAY = Number(/RUNS_PER_DAY = (\d+)/.exec(readCap(new URL('../src/installation.ts', import.meta.url), 'utf8'))[1]);

const SECRET = 'test-only-secret-test-only-secret-test';
const freePort = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
let child, base, dir, log = '';
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'durga-rt-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn('node_modules/.bin/wrangler', ['dev', '--config', 'test/wrangler.test.jsonc', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(await freePort()), '--persist-to', dir], { detached: true, env: { ...process.env, CI: '1' } });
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
const call = async (installation, ...calls) => {
  const r = await fetch(`${base}/__do`, { method: 'POST', body: JSON.stringify({ installation, calls }) });
  assert.equal(r.status, 200, await r.clone().text()); return r.json();
};
const job = (o = {}) => ({ installationId: crypto.randomUUID(), runId: 'r1', attempt: 1, kind: 'verify', expiresAt: Date.now() + 60_000, nonce: crypto.randomUUID(), ...o });
const deliver = async (j, result, signAs = j) => {
  const raw = JSON.stringify({ job: j, result });
  const r = await fetch(`${base}/jobs/result`, { method: 'POST', body: raw, headers: { 'x-durga-signature': await signCallback(await callbackKey(SECRET, signAs), raw) } });
  return [r.status, r.status === 401 ? null : (await r.json()).state];
};
const msg = (o = {}) => ({ accountId: 'u1', messageId: crypto.randomUUID(), contextId: null, taskId: null, text: '', issueKey: 'D-1', invocationType: 'ISSUE_ASSIGNMENT', pushUrl: null, ...o });

test('a result is accepted once, even when delivered 5 times at once', async () => {
  const j = job(); await call(j.installationId, ['openJob', j]);
  const all = await Promise.all(Array.from({ length: 5 }, () => deliver(j, { n: 1 })));
  assert.equal(all.filter(([, s]) => s === 'accepted').length, 1); assert.equal(all.filter(([, s]) => s === 'repeat').length, 4);
});
test('a signed result nobody asked for is refused', async () => assert.deepEqual(await deliver(job(), 1), [409, 'unknown']));
test('a result signed with the builder key is refused', async () => {
  const j = job(); await call(j.installationId, ['openJob', j]);
  assert.equal((await deliver(j, 1, { ...j, kind: 'build' }))[0], 401);
});
test('the same message twice makes one task; another person sees nothing', async () => {
  const i = crypto.randomUUID(), m = msg();
  const [a, b] = await call(i, ['receive', m], ['receive', m]);
  assert.equal(a.id, b.id);
  assert.deepEqual(await call(i, ['find', a.id, 'u2']), [null]);
  assert.deepEqual(await call(crypto.randomUUID(), ['find', a.id, 'u1']), [null]);
  const [stranger] = await call(i, ['receive', msg({ accountId: 'u2', contextId: a.contextId, issueKey: null })]);
  assert.notEqual(stranger.contextId, a.contextId); assert.equal(stranger.issueKey, null);
});
test('two people may use the same message ID', async () => {
  const i = crypto.randomUUID(), m = msg();
  const [a] = await call(i, ['receive', m]), [b] = await call(i, ['receive', { ...m, accountId: 'u2' }]), [again] = await call(i, ['receive', { ...m, accountId: 'u2' }]);
  assert.notEqual(a.id, b.id); assert.equal(b.ownerAccountId, 'u2'); assert.equal(again.id, b.id);
});
test('a follow-up joins the open task; a finished task never restarts', async () => {
  const i = crypto.randomUUID(); const [a] = await call(i, ['receive', msg()]);
  const [same] = await call(i, ['receive', msg({ contextId: a.contextId, issueKey: null })]);
  assert.equal(same.id, a.id);
  assert.equal((await call(i, ['cancel', a.id, 'u1']))[0].state, 'TASK_STATE_CANCELED');
  assert.deepEqual(await call(i, ['cancel', a.id, 'u1']), ['final']);
  assert.equal((await call(i, ['setTask', a.id, 'TASK_STATE_COMPLETED', 'x']))[0].state, 'TASK_STATE_CANCELED');
  const [next] = await call(i, ['receive', msg({ contextId: a.contextId, issueKey: null })]);
  assert.notEqual(next.id, a.id); assert.equal(next.contextId, a.contextId); assert.equal(next.issueKey, 'D-1');
});
test('ten calls at once cannot pass the budget together', async () => {
  const j = job({ kind: 'build' }); await call(j.installationId, ['openJob', j]);
  const held = await call(j.installationId, ...Array.from({ length: 10 }, () => ['reserve', j, 30, 100, 1000]));
  assert.equal(held.filter((h) => h.id).length, 3);
  await call(j.installationId, ['settle', held.find((h) => h.id).id, 1]);
  assert.ok((await call(j.installationId, ['reserve', j, 30, 100, 1000]))[0].id);
  const k = job({ kind: 'build', installationId: j.installationId }); await call(k.installationId, ['openJob', k]);
  assert.match((await call(k.installationId, ['reserve', k, 30, 100, 100]))[0].refused, /Today/);
});
test('a job is collected once, by the right kind of run', async () => {
  const ask = async (desk, ...calls) => (await fetch(`${base}/__do`, { method: 'POST', body: JSON.stringify({ desk, calls }) })).json();
  const j = job(), run = (o = {}) => ({ kind: 'verify', runId: '1', runAttempt: '1', url: 'u', ...o });
  await fetch(`${base}/__do`, { method: 'POST', body: JSON.stringify({ desk: j.nonce, calls: [['leave', { job: j, spec: { a: 1 } }]] }) });
  assert.deepEqual(await ask(j.nonce, ['take', run({ kind: 'build' })]), [null]);
  const race = await ask(j.nonce, ...Array.from({ length: 5 }, (_, i) => ['take', run({ runId: String(i) })]));
  assert.equal(race.filter(Boolean).length, 1);
  const winner = race.findIndex(Boolean);
  assert.deepEqual(await ask(j.nonce, ['take', run({ runId: String(winner) })]), [{ job: j, spec: { a: 1 } }]);
  assert.deepEqual(await ask(j.nonce, ['take', run({ runId: String(winner), runAttempt: '2' })]), [null]);
  assert.deepEqual(await ask(crypto.randomUUID(), ['take', run()]), [null]);
});
test('the gateway and Forge doors refuse strangers', async () => {
  const post = (path, auth) => fetch(base + path, { method: 'POST', body: '{"model":"durga-maker","messages":[]}', headers: auth ? { authorization: auth } : {} });
  assert.equal((await post('/v1/chat/completions')).status, 401);
  assert.equal((await post('/v1/chat/completions', `Bearer ${await mintToken(SECRET, job())}`)).status, 401);
  assert.equal((await post('/v1/chat/completions', `Bearer ${await mintToken(SECRET, job({ kind: 'build' }))}`)).status, 429);
  assert.equal((await post('/forge/a2a', 'Bearer a.b.c')).status, 401);
  assert.equal((await post('/jobs/claim', 'Bearer a.b.c')).status, 401);
  assert.equal((await fetch(`${base}/health`)).status, 200);
});

const complaints = [{ issueKey: 'S-1', summary: '', text: 'my code', reporterAccountId: 'c1', url: '' }];
const begin = async (i, o = {}) => (await call(i, ['startRun', { installationId: i, complaints, startedBy: 'u1', issueKey: null, ...o }]))[0];
const now = async (i) => (await call(i, ['currentRun']))[0];
async function until(i, ok, what) { for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) { const r = await now(i); if (ok(r)) return r; } const r = await now(i); throw new Error(`never ${what}: ${r.stage} ${r.status} ${r.blockedReason}`); }
const waiting = (i) => until(i, (r) => r.status === 'waiting', 'waiting'), ended = (i, s) => until(i, (r) => r.status === s, s);
const swipe = async (i, choiceId, o = {}) => { const c = (await now(i)).cards.at(-1); return (await call(i, ['answerCard', { cardId: c.id, choiceId, commit: c.commit, accountId: 'u1', ...o }]))[0]; };
async function jobNo(i, n) { for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) { const j = (await call(i, ['peek']))[0].jobs[n]; if (j) return j; } throw new Error(`no job ${n}`); }
const built = { files: [{ path: 'shop/js/a.js', content: 'new' }], note: 'n', seconds: 1 };
const proved = async (i, o = {}) => ({ commit: (await now(i)).commit, beforeCommit: '0'.repeat(40), verdict: 'passed', failedBefore: true, checks: [{ id: 'c1', verdict: 'passed' }], seconds: 2, pramanVersion: 'v', ...o });
async function toShip(i) { assert.ok((await begin(i)).run); await waiting(i); await swipe(i, 'p1'); await call(i, ['closeJob', await jobNo(i, 0), built]); const v = await jobNo(i, 1); await call(i, ['closeJob', v, await proved(i)]); return waiting(i); }

test('a whole run moves by itself between two swipes', async () => {
  const i = crypto.randomUUID(), r = await toShip(i); assert.equal(r.cards.at(-1).kind, 'ship'); assert.equal((await call(i, ['peek']))[0].live, 'e'.repeat(40), 'nothing is live before the yes');
  await swipe(i, 'ship'); const d = await ended(i, 'done'), w = (await call(i, ['peek']))[0]; assert.equal(w.live, d.commit); assert.deepEqual(w.log.filter((x) => x !== 'lesson' && x !== 'page'), ['support', 'issue', 'build', 'verify', 'live', 'reply'].toSpliced(4, 0, 'merge'));
  assert.deepEqual([...new Set(d.handoffs.map((h) => h.department))].sort(), ['design', 'engineering', 'operations', 'product', 'quality', 'release', 'security', 'support']);
  const supportMaker = d.handoffs.find((h) => h.department === 'support' && h.role === 'maker');
  assert.equal(supportMaker?.use?.family, 'deepseek', 'a maker handoff shows the maker model, not the checker'); assert.ok(d.handoffs.every((h) => h.outcome === 'accepted' && h.endedAt));
  assert.equal((await call(i, ['listRuns']))[0][0].proof, 'passed');
});
test('people see who is working now', async () => {
  const i = crypto.randomUUID(); await begin(i); await waiting(i); await swipe(i, 'p1'); await jobNo(i, 0); const r = await until(i, (x) => x.handoffs.at(-1)?.department === 'engineering', 'building'); assert.deepEqual([r.handoffs.at(-1).outcome, r.handoffs.at(-1).received], ['working', 'Writing the fix']);
});
test('a step that fails twice is tried again; one that always fails blocks the run', async () => {
  const a = crypto.randomUUID(); await call(a, ['set', { fail: { support: 2 } }]); await begin(a); await waiting(a); assert.equal((await call(a, ['peek']))[0].log.length, 3);
  const b = crypto.randomUUID(); await call(b, ['set', { fail: { support: 99 } }]); await begin(b); const r = await ended(b, 'blocked'); assert.match(r.blockedReason, /failed 4 times/); assert.equal((await call(b, ['peek']))[0].log.length, 4); assert.ok((await begin(b)).run, 'a blocked run does not hold the place');
});
test('a workshop that never answers is asked twice, then the run stops safely', async () => {
  const i = crypto.randomUUID(); await call(i, ['set', { jobMs: 30 }]); await begin(i); await waiting(i); await swipe(i, 'p1'); const r = await ended(i, 'blocked'); assert.match(r.blockedReason, /did not answer twice/); const w = (await call(i, ['peek']))[0]; assert.equal(w.jobs.length, 2);
  assert.deepEqual(await call(i, ['closeJob', w.jobs[0], built]), ['unknown']);
});
test('stop during going live puts the old version back', async () => {
  const i = crypto.randomUUID(); await toShip(i); await call(i, ['set', { slowLive: 300 }]); await swipe(i, 'ship');
  for (const end = Date.now() + 5000; Date.now() < end && !(await call(i, ['peek']))[0].log.includes('live');) await new Promise((r) => setTimeout(r, 5));
  const [s] = await call(i, ['stopRun', (await now(i)).id]); assert.equal(s.run.status, 'stopped');
  for (const end = Date.now() + 5000; Date.now() < end && !(await call(i, ['peek']))[0].log.includes('undo');) await new Promise((r) => setTimeout(r, 10));
  const w = (await call(i, ['peek']))[0]; assert.equal(w.live, 'e'.repeat(40)); assert.ok(!w.log.includes('reply')); assert.equal((await now(i)).status, 'stopped');
});
test('five swipes at once count once; a swipe for another version is refused', async () => {
  const i = crypto.randomUUID(); await toShip(i); assert.match((await swipe(i, 'ship', { commit: 'a'.repeat(40) })).refused, /changed/);
  const c = (await now(i)).cards.at(-1), got = await call(i, ...Array.from({ length: 5 }, () => ['answerCard', { cardId: c.id, choiceId: 'ship', commit: c.commit, accountId: 'u1' }])); assert.equal(got.filter((g) => g.run).length, 1);
  await ended(i, 'done'); assert.equal((await call(i, ['peek']))[0].log.filter((x) => x === 'live').length, 1);
});
test('one run at a time, a daily limit, and no mixing between installations', async () => {
  const i = crypto.randomUUID(), other = crypto.randomUUID(); const both = await call(i, ...[1, 2].map(() => ['startRun', { installationId: i, complaints, startedBy: 'u1', issueKey: null }])); assert.equal(both.filter((g) => g.run).length, 1); assert.equal(await now(other), null);
  assert.equal((await call(other, ['getRun', both.find((g) => g.run).run.id]))[0], null); assert.match((await call(other, ['stopRun', both.find((g) => g.run).run.id]))[0].refused, /not found/);
  for (let n = 1; n <= RUNS_PER_DAY; n++) { if (n > 1) assert.ok((await begin(i)).run, `run ${n}`); await call(i, ['stopRun', (await now(i)).id]); } assert.match((await begin(i)).refused, /recorded run/);
  assert.match((await begin(other, { complaints: [] })).refused, /no open/);
});
test('Break it at gather plants the bug, a failed proof sends it back, and a new try ships', async () => {
  const i = crypto.randomUUID();
  assert.ok((await begin(i)).run);
  await waiting(i); await swipe(i, 'p1');
  await call(i, ['set', { holdReview: true }]);
  await call(i, ['closeJob', await jobNo(i, 0), built]);
  const firstVerify = await jobNo(i, 1); await call(i, ['closeJob', firstVerify, await proved(i)]);
  const atGather = await until(i, (r) => r.stage === 'gather' && r.status === 'running', 'gather');
  const approved = atGather.commit;
  const [pressed] = await call(i, ['breakIt', { runId: atGather.id, accountId: 'u1' }]);
  assert.ok(pressed.run); assert.equal(pressed.run.status, 'running'); assert.equal(pressed.run.judge.breakIt.by, 'u1'); assert.equal(pressed.run.judge.breakIt.commit, null);
  assert.match((await call(i, ['breakIt', { runId: atGather.id, accountId: 'u1' }]))[0].refused, /Already used/);
  await call(i, ['releaseReview']);
  const planted = await until(i, (r) => r.commit !== approved && r.judge?.breakIt?.commit === r.commit && r.stage === 'prove', 'planted commit');
  const plantedCommit = planted.commit;
  const plantedVerify = await jobNo(i, 2);
  assert.equal(plantedVerify.kind, 'verify'); assert.equal(plantedVerify.attempt, 1);
  await call(i, ['closeJob', plantedVerify, await proved(i, { verdict: 'failed', failedBefore: true, checks: [{ id: 'c1', verdict: 'failed' }] })]);
  let secondBuild;
  for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) {
    const j = (await call(i, ['peek']))[0].jobs[3]; if (j) { secondBuild = j; break; }
  }
  assert.ok(secondBuild, 'a second try starts'); assert.equal(secondBuild.kind, 'build'); assert.equal(secondBuild.attempt, 2);
  await call(i, ['closeJob', secondBuild, built]);
  const secondVerify = await jobNo(i, 4); assert.equal(secondVerify.attempt, 2);
  await call(i, ['closeJob', secondVerify, await proved(i)]);
  const ship = await waiting(i);
  assert.equal(ship.cards.at(-1).kind, 'ship'); assert.equal(ship.cards.at(-1).commit, ship.commit);
  assert.notEqual(ship.commit, plantedCommit); assert.notEqual(ship.commit, approved);
  await swipe(i, 'ship');
  const done = await ended(i, 'done'), w = (await call(i, ['peek']))[0];
  assert.equal(done.commit, ship.commit); assert.equal(w.live, done.commit); assert.equal(done.judge.breakIt.commit, plantedCommit);
  assert.equal(done.releases.at(-1).commit, done.commit);
  assert.ok(done.handoffs.some((h) => h.department === 'quality' && h.role === 'checker' && /A judge put the customer's bug back into commit/.test(h.produced)));
});
test('Bad release after done is undone by watch, leaving the approved commit live and the run done', async () => {
  const i = crypto.randomUUID();
  await toShip(i); await swipe(i, 'ship');
  const done = await ended(i, 'done');
  assert.equal((await call(i, ['peek']))[0].live, done.commit);
  const [pressed] = await call(i, ['badRelease', { runId: done.id, accountId: 'u1' }]);
  assert.ok(pressed.run); assert.equal(pressed.run.status, 'running'); assert.equal(pressed.run.stage, 'watch');
  assert.equal(pressed.run.judge.badRelease.by, 'u1'); assert.equal(pressed.run.judge.badRelease.commit, null);
  assert.match((await call(i, ['badRelease', { runId: done.id, accountId: 'u1' }]))[0].refused, /Already used/);
  const after = await until(i, (r) => r.status === 'done' && r.stage === 'done' && Boolean(r.judge?.badRelease?.commit) && r.releases.length === 2 && Boolean(r.releases.at(-1).undoneAt), 'bad release undone');
  const w = (await call(i, ['peek']))[0];
  assert.equal(after.commit, done.commit);
  assert.equal(after.releases[0].commit, done.commit); assert.equal(after.releases[0].undoneAt, null);
  assert.equal(after.releases.at(-1).commit, after.judge.badRelease.commit); assert.notEqual(after.releases.at(-1).commit, done.commit);
  assert.ok(after.releases.at(-1).undoReason); assert.equal(w.live, done.commit);
});
test('an assigned task follows its run', async () => {
  const i = crypto.randomUUID(), [t] = await call(i, ['receive', msg()]); await begin(i, { taskId: t.id }); await waiting(i); const w = (await call(i, ['find', t.id, 'u1']))[0]; assert.equal(w.state, 'TASK_STATE_WORKING', 'Jira would pause an input-required task and ignore the end'); assert.match(w.message, /Decisions/);
  await call(i, ['stopRun', (await now(i)).id]); assert.equal((await call(i, ['find', t.id, 'u1']))[0].state, 'TASK_STATE_CANCELED');
});

const ticket = { issueKey: 'DUR-1', summary: 's', text: 'my code', reporterAccountId: 'c1', url: '' }, push = 'https://api.atlassian.com/cb/1';
async function pushes(i, n) { for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) { const p = (await call(i, ['pushed']))[0]; if (p.length >= n) return p; } throw new Error(`fewer than ${n} call-backs`); }
test('an assigned ticket starts a run; Jira is called back only when it ends, never paused for a swipe', async () => {
  const i = crypto.randomUUID(); await call(i, ['keepToken', 'TOK']); const [t] = await call(i, ['assign', msg({ pushUrl: push }), i, ticket]); assert.equal(t.state, 'TASK_STATE_WORKING');
  await waiting(i); assert.equal((await call(i, ['find', t.id, 'u1']))[0].state, 'TASK_STATE_WORKING');
  assert.equal((await call(i, ['assign', msg({ contextId: t.contextId, pushUrl: push }), i, ticket]))[0].id, t.id, 'a chat reply keeps the same task');
  assert.equal((await call(i, ['pushed']))[0].length, 0, 'no call-back while a person decides');
  const [c] = await call(i, ['cancel', t.id, 'u1']); assert.equal(c.state, 'TASK_STATE_CANCELED'); assert.equal((await now(i)).status, 'stopped');
  const [first] = await pushes(i, 1); assert.deepEqual([first.url, first.auth, first.body.statusUpdate.taskId, first.body.statusUpdate.status.state], [push, 'Bearer TOK', t.id, 'TASK_STATE_CANCELED']);
  assert.equal((await call(i, ['cancel', t.id, 'u1']))[0], 'final');
});
test('a ticket that cannot be used says why; a busy Jira is tried again; a refusal is not', async () => {
  const i = crypto.randomUUID(); await call(i, ['keepToken', 'TOK'], ['pushed', [503, 202]]); const [t] = await call(i, ['assign', msg({ pushUrl: push }), i, { refused: 'You cannot see DUR-1, so Durga cannot either.' }]);
  await pushes(i, 2); const [f] = await call(i, ['find', t.id, 'u1']); assert.equal(f.state, 'TASK_STATE_FAILED'); assert.match(f.message, /cannot see/); assert.equal(await now(i), null);
  const j = crypto.randomUUID(); await call(j, ['keepToken', 'TOK'], ['pushed', [403]]); await call(j, ['assign', msg({ pushUrl: push }), j, null]); await pushes(j, 1); await new Promise((r) => setTimeout(r, 1300)); assert.equal((await call(j, ['pushed']))[0].length, 1);
});
test('a second assignment while a run is going is told so', async () => {
  const i = crypto.randomUUID(); await call(i, ['assign', msg(), i, ticket]); await waiting(i); const [t] = await call(i, ['assign', msg({ accountId: 'u2' }), i, ticket]); assert.match((await call(i, ['find', t.id, 'u2']))[0].message, /still going/);
});
test('after a run ends, the lesson and the handbook are written once, and a failure there never touches the run', async () => {
  const i = crypto.randomUUID(); await toShip(i); await call(i, ['set', { fail: { lesson: 1, page: 2 } }]); await swipe(i, 'ship'); const r = await ended(i, 'done');
  let w; for (const end = Date.now() + 8000; Date.now() < end && !(w = (await call(i, ['peek']))[0]).page;) await new Promise((ok) => setTimeout(ok, 10));
  assert.equal(w.page.entries.filter((e) => e.kind === 'lesson').length, 1); assert.ok(w.page.entries.some((e) => e.kind === 'decision')); assert.equal(w.page.runs[0].releases.length, 1);
  assert.ok(!JSON.stringify(w.page).includes(complaints[0].text), 'customer words stay out of the handbook'); assert.deepEqual([w.log.filter((x) => x === 'lesson').length, w.log.filter((x) => x === 'page').length], [2, 3]);
  const [again, mem, cost] = await call(i, ['currentRun'], ['memories'], ['costs']); assert.equal(again.status, 'done'); assert.equal(again.updatedAt, r.updatedAt); assert.equal(mem.filter((e) => e.kind === 'lesson').length, 1); assert.ok(cost[0].aiUsd > 0);
});

const filmSha = (b) => createHash('sha256').update(b).digest('hex');
async function sendFilm(j, which, body, o = {}) {
  const signAs = o.signAs ?? j;
  const signature = o.signature ?? await signFilm(await callbackKey(SECRET, signAs), j.nonce, o.signWhich ?? which, (o.signBytes ?? body).length, o.sha ?? filmSha(body));
  const r = await fetch(`${base}/jobs/film?which=${o.query ?? which}`, {
    method: o.method ?? 'POST', body: o.method === 'GET' ? undefined : body,
    headers: { 'content-type': o.type ?? 'video/webm', 'x-durga-job': o.jobHeader ?? JSON.stringify(signAs), 'x-durga-signature': signature },
  });
  let json = null; try { json = await r.json(); } catch {}
  return [r.status, json];
}
test('the film door checks signature, expiry, kind, hash, type and method', async () => {
  const j = job(), body = Buffer.from('film bytes');
  await call(j.installationId, ['openJob', j]);
  assert.equal((await sendFilm(j, 'before', body, { signature: 'wrong' }))[0], 401);
  const expired = job({ expiresAt: Date.now() - 1 });
  assert.equal((await sendFilm(expired, 'before', body))[0], 401);
  const build = job({ kind: 'build' });
  await call(build.installationId, ['openJob', build]);
  assert.equal((await sendFilm(build, 'before', body, { signAs: build }))[0], 401);
  assert.equal((await sendFilm(j, 'before', body, { signBytes: Buffer.from('other') }))[0], 401);
  assert.equal((await sendFilm(j, 'before', body, { type: 'text/plain' }))[0], 415);
  assert.equal((await sendFilm(j, 'before', body, { method: 'GET' }))[0], 405);
  assert.equal((await sendFilm(j, 'side', body))[0], 400);
});
test('a film over the size limit is refused before it is read', async () => {
  const r = await fetch(`${base}/jobs/film?which=before`, { method: 'POST', body: Buffer.alloc(MAX_FILM_BYTES + 1), headers: { 'content-type': 'video/webm' } });
  assert.equal(r.status, 413);
});
test('a repeat film upload returns the first answer and is stored on the job record', async () => {
  const j = job(), body = Buffer.from('film bytes');
  await call(j.installationId, ['openJob', j]);
  assert.deepEqual(await sendFilm(j, 'before', body), [200, { url: null }]);
  assert.deepEqual(await sendFilm(j, 'before', Buffer.from('different bytes')), [200, { url: null }]);
  const k = job();
  await call(k.installationId, ['openJob', k]);
  assert.deepEqual(await call(k.installationId, ['saveFilm', k, 'before', 'https://loom.example/first']), [{ state: 'saved', url: 'https://loom.example/first' }]);
  assert.deepEqual(await call(k.installationId, ['saveFilm', k, 'before', 'https://loom.example/second']), [{ state: 'repeat', url: 'https://loom.example/first' }]);
  assert.deepEqual(await call(k.installationId, ['filmSlot', k, 'before']), [{ state: 'stored', url: 'https://loom.example/first' }]);
  assert.deepEqual(await sendFilm(k, 'before', body), [200, { url: 'https://loom.example/first' }]);
  await call(k.installationId, ['closeJob', k, {}]);
  assert.equal((await sendFilm(k, 'after', body))[0], 409);
});
test('proof video URLs come only from films stored for the job, never the result body', async () => {
  const i = crypto.randomUUID(); assert.ok((await begin(i)).run); await waiting(i); await swipe(i, 'p1');
  await call(i, ['closeJob', await jobNo(i, 0), built]);
  const v = await jobNo(i, 1);
  assert.equal((await call(i, ['saveFilm', v, 'before', 'https://loom.example/before']))[0].state, 'saved');
  assert.equal((await call(i, ['saveFilm', v, 'after', 'https://loom.example/after']))[0].state, 'saved');
  await call(i, ['closeJob', v, await proved(i, { beforeVideoUrl: 'https://evil.example/before', afterVideoUrl: 'https://evil.example/after' })]);
  const r = await waiting(i), p = r.proofs.at(-1);
  assert.equal(p.beforeVideoUrl, 'https://loom.example/before');
  assert.equal(p.afterVideoUrl, 'https://loom.example/after');
});
