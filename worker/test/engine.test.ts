import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, canShip, newRun, NotAllowed, todo, type Event } from '../src/engine.ts';
import type { DecisionCard, Run, Verdict } from '../../contracts/types.ts';

const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40), T = (m: number) => new Date(Date.UTC(2026, 11, 21, 9, m)).toISOString();
let clock = 0; const go = (r: Run, ...es: Event[]) => es.reduce((x, e) => apply(x, e, T(++clock)), r);
const card = (kind: DecisionCard['kind'], id: string, ids: string[], commit: string | null = null): DecisionCard => ({ id, runId: 'r1', kind, question: 'q', choices: ids.map((i) => ({ id: i, label: i, detail: '' })),
  proofLine: '', ifNoAnswer: 'Nothing ships.', commit, videoUrl: null, createdAt: T(0), expiresAt: '2026-12-25T00:00:00Z', answer: null });
const answer = (cardId: string, choiceId: string, commit: string | null = null): Event => ({ type: 'answered', cardId, choiceId, commit, accountId: 'u1' });
const proof = (commit: string, attempt = 1, verdict: Verdict = 'passed'): Event => ({ type: 'proved', proof: { commit, attempt, verdict, checks: [{ id: 'c1', requirementIds: ['R1'], what: 'fern10 gives 10% off', verdict }],
  pramanVersion: 'v', workshopUrl: 'u', buildSeconds: 1, beforeVideoUrl: null, afterVideoUrl: null, provedAt: T(clock) } });
const scan = (commit: string, clear = true): Event => ({ type: 'scanned', security: { commit, clear, findings: clear ? [] : [{ rule: 'secret', file: 'shop/a.js', line: 3, note: 'A key.', disputed: false }] } });
const review = (commit: string, verdict: 'ACCEPT' | 'REJECT' = 'ACCEPT', prevHash = '', hash = 'h1'): Event => ({ type: 'reviewed', review: { commit, verdict, inputsSha: 'S', defects: verdict === 'REJECT' ? ['Wrong total'] : [], requirements: [], prevHash, hash, model: 'm', family: 'f' } });
const built = (commit: string, attempt = 1): Event => ({ type: 'built', attempt, commit, pullRequestUrl: 'https://x' });
const refused = (attempt: number): Event => ({ type: 'refused', attempt, reason: 'why', card: card('ask', `ask${attempt}`, ['retry', 'stop']) });
const start = () => { clock = 0; return newRun({ id: 'r1', installationId: 'i', number: 1, complaints: [{ issueKey: 'S-1', summary: 's', text: 't', reporterAccountId: 'c', url: 'u' }], startedBy: 'u1', issueKey: null, now: T(0) }); };
const toCode = () => go(start(), { type: 'grouped', problems: [{ id: 'p1', title: 'Codes', summary: '', quotes: [] }], card: card('choose', 'k1', ['p1']) }, answer('k1', 'p1'),
  { type: 'specified', requirements: [{ id: 'R1', when: 'w', then: 't' }], issueKey: 'D-1' }, { type: 'designed', allowedFiles: ['shop/a.js'] }, { type: 'tested', testsSha: 'f'.repeat(64), branch: 'durga/r1' });
const toShip = () => go(toCode(), built(A), proof(A), scan(A), review(A), { type: 'gathered', card: card('ship', 'k2', ['ship', 'hold'], A) });
const no = (r: Run, e: Event, why?: RegExp) => { const copy = structuredClone(r); assert.throws(() => apply(r, e, T(++clock)), (x: Error) => x instanceof NotAllowed && (!why || why.test(x.message))); assert.deepEqual(r, copy); };

test('the golden path, one step at a time', () => {
  let r = start(); const seen: string[] = []; const step = (...e: Event[]) => { seen.push(todo(r).join('+') || `(${r.status})`); r = go(r, ...e); };
  step({ type: 'grouped', problems: [{ id: 'p1', title: 'Codes', summary: '', quotes: [] }], card: card('choose', 'k1', ['p1']) }); step(answer('k1', 'p1'));
  step({ type: 'specified', requirements: [{ id: 'R1', when: 'w', then: 't' }], issueKey: 'D-1' }); step({ type: 'designed', allowedFiles: ['shop/a.js'] }); step({ type: 'tested', testsSha: 'f'.repeat(64), branch: 'b' });
  step(built(A)); step(scan(A)); step(proof(A)); step(review(A)); step({ type: 'gathered', card: card('ship', 'k2', ['ship', 'hold'], A) }); step(answer('k2', 'ship', A));
  assert.deepEqual(canShip(r, A, 'S', new Date(T(59))), { allowed: true, missing: [] });
  step({ type: 'live', release: { commit: A, previousCommit: null, liveAt: T(clock), undoneAt: null, undoReason: null } }); step({ type: 'replied' }); step({ type: 'healthy' });
  assert.deepEqual(seen, ['support', '(waiting)', 'product', 'design', 'tests', 'build', 'verify+security', 'verify', 'review', 'ask-to-ship', '(waiting)', 'merge', 'reply', 'watch']);
  assert.equal(r.status, 'done'); assert.equal(r.title, 'Codes'); assert.deepEqual(todo(r), []);
});
test('a failed proof goes back with its reason, and the new version starts with nothing', () => {
  let r = go(toCode(), built(A), proof(A, 1, 'failed')); assert.deepEqual(todo(r), ['security']);
  r = go(r, scan(A)); assert.deepEqual(todo(r), ['send-back']); no(r, review(A));
  r = go(r, refused(1)); assert.deepEqual([r.stage, r.attempt, r.blockedReason], ['code', 2, 'why']);
  no(r, built(B, 1), /older try/); no(r, built(A, 2), /no new commit/);
  r = go(r, built(B, 2)); assert.deepEqual(todo(r), ['verify', 'security']); no(r, proof(A, 2), /another version/); no(r, proof(B, 1), /another version/);
});
test('not proven, an unclear scan and a rejected review each stop the version', () => {
  assert.deepEqual(todo(go(toCode(), built(A), proof(A, 1, 'not_proven'), scan(A))), ['send-back']);
  assert.deepEqual(todo(go(toCode(), built(A), proof(A), scan(A, false))), ['send-back']);
  const r = go(toCode(), built(A), proof(A), scan(A), review(A, 'REJECT')); assert.deepEqual(todo(r), ['send-back']);
  no(r, { type: 'gathered', card: card('ship', 'k2', ['ship', 'hold'], A) }, /not ready/);
});
test('after two tries a person decides', () => {
  const twice = go(toCode(), built(A), proof(A, 1, 'failed'), scan(A), refused(1), built(B, 2), proof(B, 2, 'failed'), scan(B), refused(2));
  assert.equal(twice.status, 'waiting'); assert.deepEqual(todo(twice), []); no(twice, built(C, 2), /waiting/);
  assert.equal(go(twice, answer('ask2', 'stop')).status, 'stopped');
  const more = go(twice, answer('ask2', 'retry')); assert.deepEqual([more.attempt, more.stage, more.status], [3, 'code', 'running']);
});
test('a good version cannot be sent back, and a result cannot be replaced', () => {
  const r = go(toCode(), built(A), proof(A)); no(r, refused(1), /Nothing is wrong/); no(r, proof(A, 1, 'failed'), /already/);
});
test('swipes: wrong card, person, choice, version or time', () => {
  const r = toShip(); no(r, answer('k1', 'ship', A), /closed/); no(r, { ...answer('k2', 'ship', A), accountId: '' } as Event, /person/); no(r, answer('k2', 'yes', A), /choices/);
  no(r, answer('k2', 'ship', B), /changed/); no(r, answer('k2', 'ship'), /changed/);
  assert.throws(() => apply(r, answer('k2', 'ship', A), '2026-12-26T00:00:00Z'), /expired/);
  const held = go(r, answer('k2', 'hold', A)); assert.equal(held.status, 'stopped'); assert.deepEqual(todo(held), []); no(go(r, answer('k2', 'ship', A)), answer('k2', 'ship', A), /closed/);
});
test('stages cannot be skipped', () => {
  const live: Event = { type: 'live', release: { commit: A, previousCommit: null, liveAt: T(0), undoneAt: null, undoReason: null } };
  for (const e of [built(A), proof(A), scan(A), review(A), live, { type: 'replied' }, { type: 'healthy' }, { type: 'undone', reason: 'x' }] as Event[]) no(start(), e);
  no(toCode(), live); no(toShip(), live, /waiting/); no(go(toShip(), answer('k2', 'ship', A)), { ...live, release: { ...live.release, commit: B } }, /different version/);
});
test('stop works at every point and is final', () => {
  for (const r of [start(), toCode(), toShip(), go(toCode(), built(A))]) { const s = go(r, { type: 'stopped' }); assert.equal(s.status, 'stopped'); assert.deepEqual(todo(s), []); no(s, built(A)); no(s, { type: 'stopped' }); }
});
test('a live version can be undone once', () => {
  const live = go(toShip(), answer('k2', 'ship', A), { type: 'live', release: { commit: A, previousCommit: B, liveAt: T(1), undoneAt: null, undoReason: null } });
  const u = go(live, { type: 'undone', reason: 'Checkout is broken' }); assert.equal(u.status, 'undone'); assert.ok(u.releases[0].undoneAt); no(u, { type: 'undone', reason: 'x' }); no(u, { type: 'healthy' });
});
test('reviews must follow each other, and recorded runs never change', () => {
  const r = go(toCode(), built(A), proof(A), scan(A)); no(r, review(A, 'ACCEPT', 'other'), /follow/);
  no({ ...start(), recorded: true }, { type: 'stopped' }, /recorded/); assert.deepEqual(todo({ ...start(), recorded: true }), []);
});
test('the question must offer exactly the problems found', () => no(start(), { type: 'grouped', problems: [{ id: 'p1', title: '', summary: '', quotes: [] }], card: card('choose', 'k', ['p2']) }, /match/));

test('Break it is allowed at prove, gather and ship, and refused elsewhere', () => {
  const atProve = go(toCode(), built(A)); assert.deepEqual(todo(atProve), ['verify', 'security']);
  const broke = go(atProve, { type: 'break-asked', accountId: 'u1' });
  assert.equal(broke.judge!.breakIt!.by, 'u1'); assert.equal(broke.status, 'running'); assert.deepEqual(todo(broke), ['plant']);
  const atGather = go(toCode(), built(A), proof(A), scan(A)); assert.deepEqual(todo(atGather), ['review']);
  assert.equal(go(atGather, { type: 'break-asked', accountId: 'u1' }).judge!.breakIt!.commit, null);
  const atShip = toShip(); assert.equal(atShip.status, 'waiting');
  assert.deepEqual(todo(go(atShip, { type: 'break-asked', accountId: 'u1' })), ['plant']);
  no(start(), { type: 'break-asked', accountId: 'u1' }, /proved or waits/);
  no(toCode(), { type: 'break-asked', accountId: 'u1' }, /proved or waits/);
  no({ ...toShip(), commit: null }, { type: 'break-asked', accountId: 'u1' }, /nothing to break/);
  no(toShip(), { type: 'break-asked', accountId: '' }, /person/);
});

test('Break it twice is refused, and a stale ship card cannot be answered', () => {
  const broke = go(toShip(), { type: 'break-asked', accountId: 'u1' });
  no(broke, { type: 'break-asked', accountId: 'u1' }, /Already used/);
  const card = broke.cards.find((c) => c.id === 'k2')!;
  assert.equal(card.answer, null, 'no answer is faked'); assert.equal(card.expiresAt, broke.updatedAt, 'the ship card expires now');
  no(broke, answer('k2', 'ship', A), /expired/);
  const planted = go(broke, { type: 'planted', commit: B });
  no(planted, answer('k2', 'ship', A), /expired/);
  no(planted, answer('k2', 'ship', B), /changed/);
});

test('planted needs Break it first and a genuinely new commit', () => {
  no(toCode(), { type: 'planted', commit: B }, /not asked/);
  const broke = go(toCode(), built(A), { type: 'break-asked', accountId: 'u1' });
  no(broke, { type: 'planted', commit: A }, /not a new one/);
  no(broke, { type: 'planted', commit: 'zz' }, /not a new one/);
  const planted = go(broke, { type: 'planted', commit: B });
  assert.equal(planted.commit, B); assert.equal(planted.stage, 'prove'); assert.equal(planted.judge!.breakIt!.commit, B);
  assert.deepEqual(todo(planted), ['verify', 'security']);
});

test('canShip refuses the planted commit even with an old ACCEPT review and swipe', () => {
  const planted = go(toShip(), { type: 'break-asked', accountId: 'u1' }, { type: 'planted', commit: B });
  const gate = canShip(planted, B, 'S', new Date(T(59)));
  assert.equal(gate.allowed, false); assert.match(gate.missing.join(' '), /no proof/);
});

test('Bad release is allowed only on a done, live run, and once', () => {
  const done = go(toShip(), answer('k2', 'ship', A), { type: 'live', release: { commit: A, previousCommit: B, liveAt: T(1), undoneAt: null, undoReason: null } }, { type: 'replied' }, { type: 'healthy' });
  assert.equal(done.status, 'done');
  const bad = go(done, { type: 'bad-asked', accountId: 'u1' });
  assert.equal(bad.judge!.badRelease!.by, 'u1'); assert.equal(bad.status, 'running'); assert.equal(bad.stage, 'watch'); assert.deepEqual(todo(bad), ['release-bad']);
  no(bad, { type: 'bad-asked', accountId: 'u1' }, /Already used/);
  no(toShip(), { type: 'bad-asked', accountId: 'u1' }, /live and healthy/);
  no(done, { type: 'bad-asked', accountId: '' }, /person/);
  const undoneRun = go(toShip(), answer('k2', 'ship', A), { type: 'live', release: { commit: A, previousCommit: B, liveAt: T(1), undoneAt: null, undoReason: null } }, { type: 'replied' }, { type: 'undone', reason: 'x' });
  assert.equal(undoneRun.status, 'undone');
  no(undoneRun, { type: 'bad-asked', accountId: 'u1' }, /live and healthy/);
});

test('the bad release pushes its own commit and undo puts the approved version back', () => {
  const done = go(toShip(), answer('k2', 'ship', A), { type: 'live', release: { commit: A, previousCommit: B, liveAt: T(1), undoneAt: null, undoReason: null } }, { type: 'replied' }, { type: 'healthy' });
  const bad = go(done, { type: 'bad-asked', accountId: 'u1' });
  const rel: Event = { type: 'released-bad', release: { commit: C, previousCommit: A, liveAt: T(2), undoneAt: null, undoReason: null } };
  no(go(toCode(), built(A)), rel, /not asked/); no(bad, { ...rel, release: { ...rel.release, commit: A } }, /not a new version/);
  no(bad, { ...rel, release: { ...rel.release, commit: 'zz' } }, /not a new version/);
  const released = go(bad, rel);
  assert.equal(released.judge!.badRelease!.commit, C); assert.equal(released.releases.length, 2); assert.deepEqual(todo(released), ['watch']);
  const undone = go(released, { type: 'undone', reason: 'The basket is broken.' });
  assert.equal(undone.status, 'done'); assert.equal(undone.stage, 'done'); assert.ok(undone.releases.at(-1)!.undoneAt); assert.equal(undone.releases[0]!.undoneAt, null);
});

test('only a blocked run can be resumed, by a person, and it goes on from the same step', () => {
  const T = '2026-12-21T06:00:00Z';
  const blocked = apply(start(), { type: 'blocked', reason: 'Watching the live shop failed 4 times.' }, T);
  assert.equal(blocked.status, 'blocked');
  assert.throws(() => apply(blocked, { type: 'resumed', accountId: '' }, T), /A person/);
  const back = apply(blocked, { type: 'resumed', accountId: 'p' }, T);
  assert.equal(back.status, 'running'); assert.equal(back.blockedReason, null); assert.equal(back.stage, blocked.stage);
  assert.throws(() => apply(back, { type: 'resumed', accountId: 'p' }, T), /Only a blocked run/);
  assert.throws(() => apply(apply(back, { type: 'stopped' }, T), { type: 'resumed', accountId: 'p' }, T), /Only a blocked run/);
});

test('complaints a finished, still-live run fixed and answered do not come back', async () => {
  const { stillOpen } = await import('../src/engine.ts');
  const c = (k: string) => ({ issueKey: k, summary: 's', text: 't', reporterAccountId: 'r', url: 'u' });
  const run = (status: string, keys: string[]) => ({ status, chosenProblemId: 'p', problems: [{ id: 'p', quotes: keys.map((issueKey) => ({ issueKey })) }] }) as any;
  const all = [c('A-1'), c('A-2'), c('A-3')];
  assert.deepEqual(stillOpen(all, [run('done', ['A-1', 'A-2'])]).map((x) => x.issueKey), ['A-3']);
  assert.deepEqual(stillOpen(all, [run('undone', ['A-1'])]).length, 3, 'an undone release brings them back');
  assert.deepEqual(stillOpen(all, [run('running', ['A-1'])]).length, 3);
  assert.deepEqual(stillOpen(all, [{ status: 'done', chosenProblemId: null, problems: [] } as any]).length, 3);
});
