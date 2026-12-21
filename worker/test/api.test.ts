import test from 'node:test';
import assert from 'node:assert/strict';
import { eyes, handleApi, judgeButtons, type Desk } from '../src/api.ts';
const C = 'c'.repeat(40), B = 'https://api.atlassian.com/ex/jira/11111111-1111-4111-8111-111111111111';
const run: any = { id: 'r1', title: 'T', startedAt: '2026-01-01T00:00:00Z', problems: [], requirements: [], proofs: [], reviews: [], security: [], cards: [], releases: [], chosenProblemId: null, commit: null, status: 'running', stage: 'intake', complaints: [{ issueKey: 'S-1', text: 'private words' }, { issueKey: 'S-2', text: 'x' }], issueKey: 'D-9' };
const caller = (accountId: string | null = 'u1'): any => ({ installationId: 'i', accountId });
function setup(see = ['S-1', 'S-2', 'D-9'], edit = see, reqs: any = [{ issueKey: 'S-1' }, { issueKey: 'S-2' }, { issueKey: 'S-3' }]) {
  const done: any[] = [];
  const desk = { getRun: async (id: string) => (id === 'r1' ? run : null), currentRun: async () => run, listRuns: async () => [{ id: 'r1', tickets: ['S-1', 'S-2', 'D-9'] }, { id: 'r2', tickets: ['X-1'] }, { id: 'r3', tickets: [] }], memories: async () => [{ runId: 'r1', body: 'one' }, { runId: 'r2', body: 'secret two' }, { runId: 'gone', body: 'secret old' }], costs: async () => [{ runId: 'r1' }, { runId: 'r2', title: 'secret two' }], connections: async () => [], runOfCard: async (c: string) => (c === 'card1' ? 'r1' : null),
    answerCard: async (o: any) => { done.push(o); return { run }; }, stopRun: async (id: string) => { done.push(id); return { run }; }, startRun: async (o: any) => { done.push(o); return { run }; },
    breakIt: async (o: any) => { done.push({ act: 'breakIt', ...o }); return { run }; }, resume: async (o: any) => { done.push({ act: 'resume', ...o }); return { run }; }, badRelease: async (o: any) => { done.push({ act: 'badRelease', ...o }); return { run }; },
    overview: async () => ({ limits: {}, shop: null }) } as unknown as Desk;
  const look = { requests: async () => reqs, visible: async (k: string[]) => new Set(k.filter((x) => see.includes(x))), mayEdit: async (k: string) => edit.includes(k) };
  return { done, call: (name: unknown, payload: any = {}, who = caller()) => handleApi({ name, payload }, who, desk, look) as Promise<any> };
}
const yes = { cardId: 'card1', choiceId: 'ship', commit: C };
test('a person who sees every ticket sees the run; runs on other tickets stay hidden', async () => {
  const { call } = setup(); assert.equal((await call('getRun', { runId: 'r1' })).data.id, 'r1'); assert.deepEqual((await call('listRuns')).data.map((r: any) => r.id), ['r1']); assert.equal((await call('getOverview')).data.current.id, 'r1');
});
test('missing even one ticket hides the run, its words and its existence', async () => {
  const { call, done } = setup(['S-1', 'D-9']);
  const seen = [await call('getRun', { runId: 'r1' }), await call('listRuns'), await call('getOverview'), await call('answerCard', yes), await call('stopRun', { runId: 'r1' })];
  assert.ok(!JSON.stringify(seen).includes('private words')); assert.deepEqual(seen[1].data, []); assert.equal(seen[2].data.current, null); assert.equal(done.length, 0);
  assert.deepEqual(seen[0], await call('getRun', { runId: 'none' }), 'a hidden run and a missing run look the same');
});
test('seeing is not deciding: only people who can edit every ticket may act', async () => {
  const a = setup(undefined, ['S-1', 'S-2']); assert.equal((await a.call('answerCard', yes)).error.code, 'not-allowed'); assert.equal((await a.call('stopRun', { runId: 'r1' })).error.code, 'not-allowed'); assert.equal(a.done.length, 0);
  const b = setup(); await b.call('answerCard', { ...yes, accountId: 'boss' }); assert.deepEqual(b.done[0], { ...yes, accountId: 'u1' }, 'the person comes from the token, never from the message');
});
test('the judge buttons need edit permission and take the person from the token', async () => {
  const a = setup(['S-1', 'S-2', 'D-9'], ['S-1', 'S-2']);
  assert.equal((await a.call('breakIt', { runId: 'r1' })).error.code, 'not-allowed');
  assert.equal((await a.call('badRelease', { runId: 'r1' })).error.code, 'not-allowed');
  assert.equal(a.done.length, 0);
  const hidden = setup(['S-1'], ['S-1']);
  assert.equal((await hidden.call('breakIt', { runId: 'r1' })).error.code, 'hidden');
  assert.equal((await hidden.call('badRelease', { runId: 'r1' })).error.code, 'hidden');
  assert.equal(hidden.done.length, 0);
  const b = setup();
  assert.equal((await b.call('breakIt', { runId: 'r1', accountId: 'boss' })).ok, true);
  assert.equal((await b.call('badRelease', { runId: 'r1', accountId: 'boss' })).ok, true);
  assert.deepEqual(b.done, [
    { act: 'breakIt', runId: 'r1', accountId: 'u1' },
    { act: 'badRelease', runId: 'r1', accountId: 'u1' },
  ]);
  assert.equal((await b.call('breakIt', {})).ok, false);
  assert.equal((await b.call('badRelease', { runId: 5 })).ok, false);
});
test('the overview judge buttons come from the real run state', () => {
  const A = 'a'.repeat(40), B = 'b'.repeat(40), T = '2026-12-21T09:00:00Z';
  const base: any = { ...run, commit: A, stage: 'gather', status: 'running', judge: { breakIt: null, badRelease: null } };
  assert.deepEqual(judgeButtons(base, null).breakIt, { enabled: true, reason: '' });
  assert.match(judgeButtons({ ...base, judge: { breakIt: { by: 'u1', at: T, commit: null }, badRelease: null } }, null).breakIt.reason, /Already used/);
  assert.match(judgeButtons({ ...base, stage: 'code' }, null).breakIt.reason, /proved or waits/);
  assert.match(judgeButtons({ ...base, status: 'stopped' }, null).breakIt.reason, /proved or waits/);
  const done: any = { ...base, stage: 'done', status: 'done', releases: [{ commit: A, previousCommit: null, liveAt: T, undoneAt: null, undoReason: null }] };
  assert.deepEqual(judgeButtons(done, A).badRelease, { enabled: true, reason: '' });
  assert.match(judgeButtons(done, B).badRelease.reason, /live and healthy/);
  assert.match(judgeButtons({ ...done, stage: 'watch', status: 'running' }, A).badRelease.reason, /live and healthy/);
});
test('no person, odd answers and unknown names do nothing', async () => {
  const { call, done } = setup(); assert.equal((await call('listRuns', {}, caller(null))).ok, false);
  for (const p of [{}, { ...yes, commit: 'main' }, { ...yes, commit: undefined }, { ...yes, cardId: 5 }, { ...yes, choiceId: '' }, { ...yes, cardId: 'other' }]) assert.equal((await call('answerCard', p)).ok, false);
  for (const n of ['constructor', '__proto__', null, 'setTask', 'connectForge']) assert.equal((await call(n)).error.code, 'not-ready'); assert.equal(done.length, 0);
});
test("Jira is asked as the person, at Atlassian only, and anything unclear means no", async () => {
  const sent: any[] = [], http = (reply: () => Response) => (async (u: string, i: any) => { sent.push([u, i]); return reply(); }) as any;
  const ok = eyes(B, 'U', http(() => Response.json({ issues: [{ key: 'S-1' }] }))); assert.deepEqual([...(await ok.visible(['S-1', 'S-2', '../x']))], ['S-1']);
  assert.equal(sent[0][1].headers.authorization, 'Bearer U'); assert.deepEqual(JSON.parse(sent[0][1].body).issueIdsOrKeys, ['S-1', 'S-2']);
  assert.equal(await eyes(B, 'U', http(() => Response.json({ permissions: { EDIT_ISSUES: { havePermission: true } } }))).mayEdit('S-1'), true);
  for (const r of [() => new Response('', { status: 500 }), () => new Response('', { status: 403 }), () => Response.json({})]) { const e = eyes(B, 'U', http(r)); assert.equal((await e.visible(['S-1'])).size, 0); assert.equal(await e.mayEdit('S-1'), false); }
  const n = sent.length; for (const e of [eyes(B, null, http(() => Response.json({}))), eyes('https://evil.example', 'U', http(() => Response.json({})))]) { assert.equal((await e.visible(['S-1'])).size, 0); assert.equal(await e.mayEdit('S-1'), false); } assert.equal(sent.length, n, 'no token leaves');
});
test('memory, costs and why follow the same tickets as the runs', async () => {
  const a = setup(); assert.deepEqual((await a.call('getMemory')).data.map((e: any) => e.runId), ['r1']); assert.deepEqual((await a.call('getCosts')).data.rows.map((e: any) => e.runId), ['r1']); assert.equal((await a.call('getWhy', { runId: 'r1' })).data[0].label, 'Asked');
  const b = setup(['S-1']); for (const n of ['getMemory', 'getCosts', 'getWhy']) { const s = JSON.stringify(await b.call(n, { runId: 'r1' })); assert.ok(!/secret|S-2|"r1"/.test(s), s); }
});
test('starting a run uses only requests the person may edit, and the person and site come from the token', async () => {
  const a = setup(undefined, ['S-1', 'S-2']); await a.call('startRun', { installationId: 'other', startedBy: 'boss', complaints: [{ issueKey: 'X-9' }] });
  assert.deepEqual(a.done[0], { installationId: 'i', complaints: [{ issueKey: 'S-1' }, { issueKey: 'S-2' }], startedBy: 'u1', issueKey: null });
  assert.equal((await setup(undefined, []).call('startRun')).error.code, 'not-allowed'); assert.equal((await setup(undefined, undefined, []).call('startRun')).ok, false);
  assert.equal((await setup(undefined, undefined, { refused: 'no' }).call('startRun')).error.message, 'no'); assert.equal((await setup().call('startRun', {}, caller(null))).ok, false);
});

test('resume needs edit permission on every ticket and takes the person from the token', async () => {
  const a = setup(['S-1', 'S-2', 'D-9'], ['S-1', 'S-2']);
  assert.equal((await a.call('resume', { runId: 'r1' })).error.code, 'not-allowed'); assert.equal(a.done.length, 0);
  const hidden = setup(['S-1'], ['S-1']);
  assert.equal((await hidden.call('resume', { runId: 'r1' })).error.code, 'hidden'); assert.equal(hidden.done.length, 0);
  const b = setup();
  assert.equal((await b.call('resume', { runId: 'r1', accountId: 'boss' })).ok, true);
  assert.deepEqual(b.done[0], { act: 'resume', runId: 'r1', accountId: 'u1' });
  assert.equal((await b.call('resume', {})).error.code, 'bad-request');
});
test('the recorded run is the newest finished run this person may see, marked recorded; else nothing', async () => {
  const runs = [{ id: 'r2', status: 'done', tickets: ['X-1'] }, { id: 'r1', status: 'done', tickets: ['S-1'] }];
  const full: any = { r1: { id: 'r1', status: 'done', recorded: false, title: 't' }, r2: { id: 'r2', status: 'done', recorded: false, title: 'secret' } };
  const desk = { listRuns: async () => runs, getRun: async (id: string) => full[id] ?? null } as unknown as Desk;
  const call = (see: string[]) => handleApi({ name: 'getRecordedRun', payload: {} }, caller(), desk, { requests: async () => [], visible: async (k: string[]) => new Set(k.filter((x) => see.includes(x))), mayEdit: async () => false }) as Promise<any>;
  const r = await call(['S-1']);
  assert.equal(r.data.id, 'r1', 'never the hidden run, even though it is newer'); assert.equal(r.data.recorded, true);
  assert.equal(full.r1.recorded, false, 'the stored run itself is not changed');
  assert.equal((await call([])).data, null);
});
