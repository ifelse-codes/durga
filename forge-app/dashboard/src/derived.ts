import type { DecisionCard } from '../../../contracts/types.ts';
// Small derived values shared by several pages. All read-only over a Run.
import type { Proof, Review, Run, SecurityResult, Verdict } from '../../../contracts/types.ts';

export function latestProof(run: Run): Proof | null {
  return run.proofs.at(-1) ?? null;
}
export function latestReview(run: Run): Review | null {
  return run.reviews.at(-1) ?? null;
}
export function latestSecurity(run: Run): SecurityResult | null {
  return run.security.at(-1) ?? null;
}

/** The run's overall verdict, or null before it is proven. */
export function overallVerdict(run: Run): Verdict | null {
  return latestProof(run)?.verdict ?? null;
}

/** One short line describing where the proof stands. */
export function proofLine(run: Run): string {
  const p = latestProof(run);
  if (!p) return 'Not proven yet';
  if (p.verdict === 'passed') {
    const passed = p.checks.filter((c) => c.verdict === 'passed').length;
    return `${passed} of ${p.checks.length} checks passed`;
  }
  if (p.verdict === 'failed') return 'The proof failed';
  return 'Not proven';
}

/** A short, safe label for the first 7 characters of a commit hash. */
export function shortCommit(hash: string | null | undefined): string {
  if (!hash) return 'Not yet';
  return hash.slice(0, 7);
}

/** Only the newest card can be answered (the Worker refuses any other), so only it is waiting.
 *  An older unanswered card, such as a ship card from before Break it, is closed. */
export function waitingCards(run: { cards: DecisionCard[] } | null | undefined): DecisionCard[] {
  const last = run?.cards.at(-1);
  return last && !last.answer ? [last] : [];
}
