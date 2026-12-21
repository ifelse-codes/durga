import test from 'node:test';
import assert from 'node:assert/strict';
import { whyOf } from '../src/why.ts';
import type { DecisionCard, Run } from '../../contracts/types.ts';

const T = (min: number) => new Date(Date.UTC(2026, 11, 20, 9, min)).toISOString();

const base = (): Run => ({
  id: 'r1', installationId: 'i', number: 1, title: 'Run 1', stage: 'done', status: 'done', attempt: 1,
  issueKey: null, startedBy: 'u1', startedAt: T(0), updatedAt: T(30),
  complaints: [], problems: [], chosenProblemId: null, requirements: [], allowedFiles: [], testsSha: null,
  branch: null, commit: null, pullRequestUrl: null, handoffs: [], proofs: [], reviews: [], security: [],
  cards: [], releases: [], links: [], recorded: false, blockedReason: null,
});

const card = (kind: DecisionCard['kind'], id: string, choices: string[], answer: string, commit: string | null = null): DecisionCard => ({
  id, runId: 'r1', kind, question: 'q', choices: choices.map((c) => ({ id: c, label: c, detail: '' })),
  proofLine: '', ifNoAnswer: 'Nothing ships.', commit, videoUrl: null, createdAt: T(0), expiresAt: '2026-12-25T00:00:00Z',
  answer: { choiceId: answer, accountId: 'u1', at: T(5) },
});

const passedProof = (commit: string, attempt = 1) => ({ commit, attempt, verdict: 'passed' as const, checks: [{ id: 'c1', requirementIds: ['R1'], what: 'a code works', verdict: 'passed' as const }], pramanVersion: 'v', workshopUrl: 'https://github.com/x/actions/runs/1', buildSeconds: 60, beforeVideoUrl: null, afterVideoUrl: null, provedAt: T(15) });
const failedProof = (commit: string, attempt = 1) => ({ commit, attempt, verdict: 'failed' as const, checks: [{ id: 'c1', requirementIds: ['R1'], what: 'a code works', verdict: 'failed' as const }], pramanVersion: 'v', workshopUrl: 'u', buildSeconds: 30, beforeVideoUrl: null, afterVideoUrl: null, provedAt: T(10) });

test('a normal run tells the whole story, oldest first', () => {
  const run: Run = {
    ...base(),
    complaints: [{ issueKey: 'S-1', summary: 's', text: 'secret', reporterAccountId: 'c', url: 'u' }],
    problems: [{ id: 'p1', title: 'Codes refused', summary: 's', quotes: [{ issueKey: 'S-1', text: 'my code' }] }],
    chosenProblemId: 'p1',
    requirements: [{ id: 'R1', when: 'a code is entered', then: 'it works' }],
    commit: 'a'.repeat(40),
    cards: [card('choose', 'k1', ['p1'], 'p1'), card('ship', 'k2', ['ship', 'hold'], 'ship', 'a'.repeat(40))],
    proofs: [passedProof('a'.repeat(40))],
    reviews: [{ commit: 'a'.repeat(40), verdict: 'ACCEPT', inputsSha: 'S', defects: [], requirements: [], prevHash: '', hash: 'h', model: 'm', family: 'f' }],
    security: [{ commit: 'a'.repeat(40), clear: true, findings: [] }],
    releases: [{ commit: 'a'.repeat(40), previousCommit: null, liveAt: T(20), undoneAt: null, undoReason: null }],
    pullRequestUrl: 'https://bitbucket.org/w/r/pull-requests/1',
  };
  const steps = whyOf(run);
  assert.deepEqual(steps.map((s) => s.label), ['Asked', 'Chosen', 'Planned', 'Proof', 'Review', 'Security', 'Approved', 'Live', 'Replied']);
  assert.equal(steps[0].detail, 'Ticket S-1.');
  assert.ok(!steps[0].detail.includes('secret'), 'customer text must not appear');
  assert.equal(steps[1].detail, 'A person chose "Codes refused".');
  assert.equal(steps[3].link?.url, 'https://bitbucket.org/w/r/pull-requests/1');
  assert.equal(steps[4].detail, 'The review accepted.');
  assert.equal(steps[5].detail, 'The security scan found nothing.');
  // oldest first: every `at` is not earlier than the one before it.
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i].at >= steps[i - 1].at);
});

test('an undone run ends with the undo', () => {
  const run: Run = {
    ...base(),
    complaints: [{ issueKey: 'S-1', summary: 's', text: 't', reporterAccountId: 'c', url: 'u' }],
    problems: [{ id: 'p1', title: 'Codes', summary: 's', quotes: [] }], chosenProblemId: 'p1',
    cards: [card('choose', 'k1', ['p1'], 'p1'), card('ship', 'k2', ['ship', 'hold'], 'ship', 'a'.repeat(40))],
    releases: [{ commit: 'a'.repeat(40), previousCommit: null, liveAt: T(20), undoneAt: T(25), undoReason: 'Checkout broke' }],
    stage: 'watch', status: 'undone',
  };
  const steps = whyOf(run);
  assert.equal(steps.at(-1)?.label, 'Undone');
  assert.equal(steps.at(-1)?.detail, 'The release was undone: Checkout broke.');
});

test('a blocked run says what it was blocked on', () => {
  const run: Run = { ...base(), stage: 'code', status: 'blocked', blockedReason: 'The build failed four times.', complaints: [{ issueKey: 'S-1', summary: 's', text: 't', reporterAccountId: 'c', url: 'u' }] };
  const steps = whyOf(run);
  assert.equal(steps.at(-1)?.label, 'Blocked');
  assert.equal(steps.at(-1)?.detail, 'Blocked: The build failed four times.');
});

test('a run with two tries lists the refused one and the passing proof', () => {
  const run: Run = {
    ...base(),
    commit: 'b'.repeat(40),
    complaints: [{ issueKey: 'S-1', summary: 's', text: 't', reporterAccountId: 'c', url: 'u' }],
    proofs: [failedProof('a'.repeat(40), 1), passedProof('b'.repeat(40), 2)],
  };
  const steps = whyOf(run);
  const labels = steps.map((s) => s.label);
  assert.equal(steps.find((s) => s.label === 'Try 1 refused')?.detail, 'The proof failed: a code works.');
  assert.ok(labels.indexOf('Try 1 refused') < labels.indexOf('Proof'), 'the refused try comes before the proof');
  assert.deepEqual(labels, ['Asked', 'Try 1 refused', 'Proof']);
});

test('an empty run has no story', () => {
  assert.deepEqual(whyOf(base()), []);
});

test('titles keep their own HTML and quotes as data, nothing is altered', () => {
  const run: Run = { ...base(), problems: [{ id: 'p1', title: '<b>Codes</b> & "off"', summary: 's', quotes: [] }], chosenProblemId: 'p1', cards: [card('choose', 'k1', ['p1'], 'p1')] };
  const chosen = whyOf(run).find((s) => s.label === 'Chosen');
  assert.equal(chosen?.detail, 'A person chose "<b>Codes</b> & "off"".');
});

test('a non-https link is never attached to a step', () => {
  const run: Run = {
    ...base(),
    complaints: [{ issueKey: 'S-1', summary: 's', text: 't', reporterAccountId: 'c', url: 'u' }],
    commit: 'a'.repeat(40),
    proofs: [passedProof('a'.repeat(40))],
    pullRequestUrl: 'javascript:alert(1)',
  };
  const proof = whyOf(run).find((s) => s.label === 'Proof');
  assert.equal(proof?.link, null);
  for (const s of whyOf(run)) assert.equal(s.link, null);
});

test('a passed proof for another version gives no Proof step', () => {
  const run: Run = { ...base(), commit: 'b'.repeat(40), proofs: [passedProof('a'.repeat(40), 1)] };
  assert.deepEqual(whyOf(run).map((s) => s.label), []);
});

test('a newer failed try hides an earlier passed proof', () => {
  const run: Run = {
    ...base(),
    commit: 'a'.repeat(40),
    proofs: [passedProof('a'.repeat(40), 1), failedProof('a'.repeat(40), 2)],
  };
  const labels = whyOf(run).map((s) => s.label);
  assert.ok(!labels.includes('Proof'), 'a proof that was superseded is not the proof');
  assert.deepEqual(labels, ['Try 2 refused']);
});

test('a review and a security scan for another version are not shown', () => {
  const run: Run = {
    ...base(),
    commit: 'b'.repeat(40),
    proofs: [passedProof('b'.repeat(40), 1)],
    reviews: [{ commit: 'a'.repeat(40), verdict: 'ACCEPT', inputsSha: 'S', defects: [], requirements: [], prevHash: '', hash: 'h', model: 'm', family: 'f' }],
    security: [{ commit: 'a'.repeat(40), clear: true, findings: [] }],
  };
  const labels = whyOf(run).map((s) => s.label);
  assert.deepEqual(labels, ['Proof']);
});
