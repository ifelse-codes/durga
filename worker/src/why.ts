// The story of one run, oldest first, for "Why did we ship this?". Pure: it reads a run and nothing else.
// Every step is a fact that is present in the run; a missing fact gives no step. Links come only from the run and only https.
import type { WhyStep } from '../../contracts/api.ts';
import type { Link, Proof, Run } from '../../contracts/types.ts';

const isHttps = (url: string): boolean => { try { return new URL(url).protocol === 'https:'; } catch { return false; } };
const last = <T>(items: T[]): T | undefined => items[items.length - 1];

function refusalReason(proof: Proof): string {
  if (proof.verdict === 'not_proven') return 'The proof was not proven.';
  const bad = proof.checks.filter((c) => c.verdict !== 'passed').map((c) => c.what);
  return bad.length ? `The proof failed: ${bad.join('; ')}.` : 'The proof failed.';
}

function pullRequestLink(run: Run): Link | null {
  return run.pullRequestUrl && isHttps(run.pullRequestUrl)
    ? { product: 'bitbucket', label: 'Pull request', url: run.pullRequestUrl }
    : null;
}

export function whyOf(run: Run): WhyStep[] {
  const steps: WhyStep[] = [];
  let cursor = run.startedAt;
  // Never move back: a card answered early can still be reported after the proof, and the story is oldest first.
  const at = (when?: string): string => { if (when && when > cursor) cursor = when; return cursor; };

  const keys = [...new Set(run.complaints.map((c) => c.issueKey))];
  if (keys.length) {
    steps.push({ label: 'Asked', detail: `${keys.length === 1 ? 'Ticket' : 'Tickets'} ${keys.join(', ')}.`, at: at(run.startedAt), link: null });
  }

  const chosen = run.problems.find((p) => p.id === run.chosenProblemId);
  const choose = run.cards.find((c) => c.kind === 'choose' && c.answer);
  if (chosen) {
    steps.push({ label: 'Chosen', detail: `A person chose "${chosen.title}".`, at: at(choose?.answer?.at), link: null });
  }

  if (run.requirements.length) {
    steps.push({ label: 'Planned', detail: `${run.requirements.map((r) => `${r.id}: when ${r.when}, ${r.then}`).join(' ')}.`, at: at(), link: null });
  }

  for (const proof of run.proofs) {
    if (proof.verdict === 'passed') continue;
    steps.push({ label: `Try ${proof.attempt} refused`, detail: refusalReason(proof), at: at(proof.provedAt), link: null });
  }

  // Only the newest proof counts, and only when it passed for the commit the run shipped.
  const commit = run.commit;
  const newestProof = last(run.proofs);
  const passed = newestProof && newestProof.verdict === 'passed' && commit !== null && newestProof.commit === commit ? newestProof : undefined;
  if (passed) {
    steps.push({
      label: 'Proof',
      detail: `${passed.checks.length} ${passed.checks.length === 1 ? 'check' : 'checks'} passed. The old version failed the same test.`,
      at: at(passed.provedAt),
      link: pullRequestLink(run),
    });
  }

  const review = commit === null ? undefined : last(run.reviews.filter((r) => r.commit === commit));
  if (review) {
    steps.push({ label: 'Review', detail: review.verdict === 'ACCEPT' ? 'The review accepted.' : `The review rejected: ${review.defects.join('; ') || 'no defects listed'}.`, at: at(), link: null });
  }

  const security = commit === null ? undefined : last(run.security.filter((s) => s.commit === commit));
  if (security) {
    steps.push({ label: 'Security', detail: security.clear ? 'The security scan found nothing.' : `The security scan found: ${security.findings.map((f) => f.note).join('; ')}.`, at: at(), link: null });
  }

  const ship = run.cards.find((c) => c.kind === 'ship' && c.answer?.choiceId === 'ship');
  if (ship?.answer) {
    steps.push({ label: 'Approved', detail: 'A person said ship it.', at: at(ship.answer.at), link: null });
  }

  const release = last(run.releases);
  if (release) {
    steps.push({ label: 'Live', detail: `Went live (commit ${release.commit.slice(0, 7)}).`, at: at(release.liveAt), link: null });
    if (run.stage === 'watch' || run.stage === 'done') {
      steps.push({ label: 'Replied', detail: 'Customers got a reply.', at: at(), link: null });
    }
    if (release.undoneAt) {
      steps.push({ label: 'Undone', detail: `The release was undone: ${release.undoReason ?? 'no reason given'}.`, at: at(release.undoneAt), link: null });
    }
  }

  if (run.status === 'blocked') {
    steps.push({ label: 'Blocked', detail: run.blockedReason ? `Blocked: ${run.blockedReason}` : 'Blocked.', at: at(run.updatedAt), link: null });
  }

  return steps;
}
