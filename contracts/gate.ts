// The merge gate. Pure and small on purpose: the Worker calls this right before it uses the merge key.
import type { DecisionCard, Proof, Review, Run, SecurityResult } from './types.ts';

export interface GateResult { allowed: boolean; missing: string[] }

const FULL_COMMIT = /^[0-9a-f]{40}$/;
const last = <T>(items: T[]): T | undefined => items[items.length - 1];

/**
 * May `commit` be merged for this run? `headCommit` is what Bitbucket says the branch points at now,
 * read by the caller immediately before merging.
 */
export function canShip(run: Run, headCommit: string, expectedReviewInputsSha: string, now: Date): GateResult {
  const missing: string[] = [];
  const commit = run.commit ?? '';
  if (!FULL_COMMIT.test(commit)) missing.push('The run has no commit.');
  if (commit !== headCommit) missing.push('The branch has changed since it was proved.');
  if (run.status === 'stopped' || run.status === 'failed' || run.status === 'undone') missing.push(`The run is ${run.status}.`);
  if (run.recorded) missing.push('A recorded run cannot ship.');

  // Only the newest result for this commit counts, so a later failure cancels an earlier pass.
  const proof: Proof | undefined = last(run.proofs.filter((p) => p.commit === commit));
  if (!proof) missing.push('There is no proof for this commit.');
  else {
    if (proof.verdict !== 'passed') missing.push(`The proof is ${proof.verdict === 'failed' ? 'failed' : 'not proven'}.`);
    if (proof.checks.length === 0) missing.push('The proof has no checks.');
    if (proof.checks.some((c) => c.verdict !== 'passed')) missing.push('At least one check did not pass.');
    const covered = new Set(proof.checks.flatMap((c) => c.requirementIds));
    for (const r of run.requirements) if (!covered.has(r.id)) missing.push(`Requirement ${r.id} has no check.`);
  }
  if (run.requirements.length === 0) missing.push('The run has no requirements.');

  const review: Review | undefined = last(run.reviews.filter((r) => r.commit === commit));
  if (!review) missing.push('There is no review for this commit.');
  else {
    if (review.verdict !== 'ACCEPT') missing.push('The reviewer rejected it.');
    if (!expectedReviewInputsSha || review.inputsSha !== expectedReviewInputsSha) missing.push('The review was made from different inputs.');
  }

  const security: SecurityResult | undefined = last(run.security.filter((s) => s.commit === commit));
  if (!security) missing.push('There is no security scan for this commit.');
  else if (!security.clear) missing.push('Security found a problem.');

  const card: DecisionCard | undefined = last(run.cards.filter((c) => c.kind === 'ship'));
  if (!card || card.commit !== commit) missing.push('Nobody was asked to approve this commit.');
  else if (!card.answer) missing.push('Nobody has approved it yet.');
  else {
    if (card.answer.choiceId !== 'ship') missing.push('The person said no.');
    if (!card.answer.accountId) missing.push('The approval has no person.');
    const at = Date.parse(card.answer.at);
    if (!(at <= Date.parse(card.expiresAt)) || !(at <= now.getTime())) missing.push('The approval is not valid in time.');
    if (proof && !(Date.parse(proof.provedAt) <= at)) missing.push('The approval came before the proof.');
  }
  return { allowed: missing.length === 0, missing };
}
