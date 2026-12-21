import test from 'node:test';
import assert from 'node:assert/strict';
import { canShip } from './gate.ts';
import type { Run } from './types.ts';

const A = 'a'.repeat(40), B = 'b'.repeat(40), SHA = 'inputs-1';
const now = new Date('2026-12-21T10:00:00Z');
const good = (): Run => ({
  id: 'r1', installationId: 'i1', number: 1, title: 't', stage: 'ship', status: 'waiting', attempt: 1, issueKey: 'D-1',
  startedBy: 'u1', startedAt: '2026-12-21T09:00:00Z', updatedAt: '2026-12-21T09:30:00Z', complaints: [], problems: [],
  chosenProblemId: 'p1', requirements: [{ id: 'R1', when: 'w', then: 't' }], allowedFiles: [], testsSha: 'x',
  branch: 'b', commit: A, pullRequestUrl: null, handoffs: [],
  proofs: [{ commit: A, attempt: 1, verdict: 'passed', checks: [{ id: 'c1', requirementIds: ['R1'], what: 'w', verdict: 'passed' }],
    pramanVersion: 'v', workshopUrl: 'u', buildSeconds: 1, beforeVideoUrl: null, afterVideoUrl: null, provedAt: '2026-12-21T09:20:00Z' }],
  reviews: [{ commit: A, verdict: 'ACCEPT', inputsSha: SHA, defects: [], requirements: [], prevHash: '', hash: 'h', model: 'm', family: 'f' }],
  security: [{ commit: A, clear: true, findings: [] }],
  cards: [{ id: 'k', runId: 'r1', kind: 'ship', question: 'q', choices: [], proofLine: '', ifNoAnswer: '', commit: A, videoUrl: null,
    createdAt: '2026-12-21T09:25:00Z', expiresAt: '2026-12-22T09:25:00Z', answer: { choiceId: 'ship', accountId: 'u1', at: '2026-12-21T09:40:00Z' } }],
  releases: [], links: [], recorded: false, blockedReason: null,
});
const ask = (r: Run, head = A, sha = SHA) => canShip(r, head, sha, now);

test('ships when every gate is green for the same commit', () => assert.deepEqual(ask(good()), { allowed: true, missing: [] }));

const cases: [string, (r: Run) => void, RegExp][] = [
  ['no proof', (r) => { r.proofs = []; }, /no proof/],
  ['failed proof', (r) => { r.proofs[0].verdict = 'failed'; }, /failed/],
  ['not proven', (r) => { r.proofs[0].verdict = 'not_proven'; }, /not proven/],
  ['passed label but a failed check', (r) => { r.proofs[0].checks[0].verdict = 'failed'; }, /did not pass/],
  ['no checks', (r) => { r.proofs[0].checks = []; }, /no checks/],
  ['requirement without a check', (r) => { r.requirements.push({ id: 'R2', when: '', then: '' }); }, /R2/],
  ['no requirements', (r) => { r.requirements = []; }, /no requirements/],
  ['proof for another commit', (r) => { r.proofs[0].commit = B; }, /no proof/],
  ['later failure cancels a pass', (r) => { r.proofs.push({ ...r.proofs[0], verdict: 'failed' }); }, /failed/],
  ['no review', (r) => { r.reviews = []; }, /no review/],
  ['rejected review', (r) => { r.reviews[0].verdict = 'REJECT'; }, /rejected/],
  ['review for another commit', (r) => { r.reviews[0].commit = B; }, /no review/],
  ['no scan', (r) => { r.security = []; }, /no security/],
  ['scan not clear', (r) => { r.security[0].clear = false; }, /Security/],
  ['no card', (r) => { r.cards = []; }, /asked/],
  ['no swipe', (r) => { r.cards[0].answer = null; }, /Nobody has approved/],
  ['swiped no', (r) => { r.cards[0].answer!.choiceId = 'hold'; }, /said no/],
  ['swipe for another commit', (r) => { r.cards[0].commit = B; }, /asked/],
  ['late swipe', (r) => { r.cards[0].expiresAt = '2026-12-21T09:30:00Z'; }, /in time/],
  ['swipe dated in the future', (r) => { r.cards[0].answer!.at = '2026-12-21T11:00:00Z'; }, /in time/],
  ['unreadable swipe time', (r) => { r.cards[0].answer!.at = 'x'; }, /in time/],
  ['swipe before proof', (r) => { r.proofs[0].provedAt = '2026-12-21T09:50:00Z'; }, /before the proof/],
  ['stopped run', (r) => { r.status = 'stopped'; }, /stopped/],
  ['recorded run', (r) => { r.recorded = true; }, /recorded/i],
  ['new commit cancels old approvals', (r) => { r.commit = B; }, /no proof/],
];
for (const [name, change, want] of cases) test(`refuses: ${name}`, () => {
  const r = good(); change(r); const out = ask(r, r.commit!);
  assert.equal(out.allowed, false); assert.match(out.missing.join(' '), want);
});
test('refuses: branch moved after proof', () => assert.equal(ask(good(), B).allowed, false));
test('refuses: review made from other inputs', () => assert.equal(ask(good(), A, 'other').allowed, false));
test('refuses: missing expected review inputs', () => { const r = good(); r.reviews[0].inputsSha = ''; assert.equal(ask(r, A, '').allowed, false); });
