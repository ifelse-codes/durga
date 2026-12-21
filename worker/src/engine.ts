// Where a run is, and what may happen next. Pure: no network, no clock, no storage. The Durable Object does the work.
import { canShip } from '../../contracts/gate.ts';
import type { Complaint, DecisionCard, Problem, Proof, Release, Requirement, Review, Run, SecurityResult, Stage } from '../../contracts/types.ts';

export const MAX_TRIES = 2;

export type Event =
  | { type: 'grouped'; problems: Problem[]; card: DecisionCard }
  | { type: 'answered'; cardId: string; choiceId: string; commit: string | null; accountId: string }
  | { type: 'specified'; requirements: Requirement[]; issueKey: string }
  | { type: 'designed'; allowedFiles: string[] }
  | { type: 'tested'; testsSha: string; branch: string }
  | { type: 'built'; attempt: number; commit: string; pullRequestUrl: string }
  | { type: 'proved'; proof: Proof }
  | { type: 'scanned'; security: SecurityResult }
  | { type: 'reviewed'; review: Review }
  | { type: 'gathered'; card: DecisionCard }
  | { type: 'live'; release: Release }
  | { type: 'replied' }
  | { type: 'healthy' }
  | { type: 'undone'; reason: string }
  | { type: 'refused'; attempt: number; reason: string; card: DecisionCard }
  | { type: 'blocked'; reason: string }
  | { type: 'break-asked'; accountId: string }
  | { type: 'resumed'; accountId: string }
  | { type: 'planted'; commit: string }
  | { type: 'bad-asked'; accountId: string }
  | { type: 'released-bad'; release: Release }
  | { type: 'stopped' };

export class NotAllowed extends Error {}
const need: (ok: unknown, why: string) => asserts ok = (ok, why) => { if (!ok) throw new NotAllowed(why); };
const last = <T>(a: T[]): T | undefined => a[a.length - 1];
export const openCard = (run: Run): DecisionCard | null => { const c = last(run.cards); return c && !c.answer ? c : null; };
const OVER = new Set<Run['status']>(['done', 'stopped', 'failed', 'undone']);

/** Results for the commit being worked on now. Anything older does not count. */
export function evidence(run: Run) {
  const here = <T extends { commit: string }>(a: T[]) => last(a.filter((x) => x.commit === run.commit));
  return { proof: here(run.proofs), security: here(run.security), review: here(run.reviews) };
}

/** Why this commit cannot go to a person yet. Null means it can. Undefined means a result is still missing. */
export function problemWith(run: Run): string | null | undefined {
  const { proof, security, review } = evidence(run);
  if (proof && proof.verdict !== 'passed') {
    const bad = proof.checks.filter((c) => c.verdict !== 'passed').map((c) => c.what);
    return `Quality: the proof is ${proof.verdict === 'failed' ? 'failed' : 'not proven'}.${bad.length ? ` ${bad.join('; ')}` : ''}`;
  }
  if (security && !security.clear) return `Security: ${security.findings.filter((f) => !f.disputed).map((f) => `${f.note} (${f.file}:${f.line})`).join('; ') || 'not clear.'}`;
  if (review && review.verdict !== 'ACCEPT') return `Review: ${review.defects.join('; ') || 'rejected.'}`;
  return proof && security && review ? null : undefined;
}

function at(run: Run, ...stages: Stage[]) { need(stages.includes(run.stage), `This cannot happen at the "${run.stage}" stage.`); }

function back(run: Run, reason: string, card: DecisionCard) {
  if (run.attempt < MAX_TRIES) { run.attempt += 1; run.stage = 'code'; run.blockedReason = reason; return; }
  need(card.kind === 'ask' && card.runId === run.id && !card.answer, 'A question for a person is needed after two tries.');
  run.cards.push(card); run.status = 'waiting'; run.blockedReason = reason;
}

/** Returns the new run. Throws NotAllowed, and changes nothing, if the event does not belong here. `now` is an ISO time. */
export function apply(before: Run, e: Event, now: string): Run {
  const run = structuredClone(before);
  need(!run.recorded, 'A recorded run cannot change.');
  if (e.type === 'stopped') { need(!OVER.has(run.status), 'This run is already over.'); run.status = 'stopped'; run.updatedAt = now; return run; }

  if (e.type === 'break-asked') {
    need(!run.judge?.breakIt, 'Already used in this run.');
    need(!OVER.has(run.status), `This run is ${run.status}.`);
    need(run.stage === 'prove' || run.stage === 'gather' || run.stage === 'ship', 'Break it works while a change is being proved or waits for a swipe.');
    need(run.commit, 'There is nothing to break yet.');
    need(e.accountId, 'A person is needed to break it.');
    run.judge ??= { breakIt: null, badRelease: null };
    run.judge.breakIt = { by: e.accountId, at: now, commit: null };
    run.status = 'running';
    // The ship card was for the old commit. It expires now, so nobody can answer it.
    for (const card of run.cards) if (card.kind === 'ship' && !card.answer) card.expiresAt = now;
    run.updatedAt = now;
    return run;
  }

  // A person sends a blocked run back to work. It goes on from the step that stopped, with fresh tries.
  // Nothing is skipped: every gate is asked again when its step runs.
  if (e.type === 'resumed') {
    need(run.status === 'blocked', 'Only a blocked run can be resumed.');
    need(e.accountId, 'A person is needed to resume it.');
    run.status = 'running'; run.blockedReason = null; run.updatedAt = now;
    return run;
  }

  if (e.type === 'bad-asked') {
    need(!run.judge?.badRelease, 'Already used in this run.');
    need(run.status === 'done', 'Bad release works after a run is live and healthy.');
    const rel = last(run.releases);
    need(rel && rel.commit === run.commit && !rel.undoneAt, 'Bad release works after a run is live and healthy.');
    need(e.accountId, 'A person is needed to release badly.');
    run.judge ??= { breakIt: null, badRelease: null };
    run.judge.badRelease = { by: e.accountId, at: now, commit: null };
    run.status = 'running';
    run.stage = 'watch';
    run.updatedAt = now;
    return run;
  }

  need(!OVER.has(run.status), `This run is ${run.status}.`);
  need(run.status !== 'waiting' || e.type === 'answered', 'This run is waiting for a person.');
  need(run.status !== 'blocked', 'This run is blocked.');

  switch (e.type) {
    case 'grouped':
      at(run, 'intake');
      need(e.problems.length > 0, 'No problem was found.');
      need(e.card.kind === 'choose' && e.card.runId === run.id && !e.card.answer, 'The question is not valid.');
      need(e.card.choices.length === e.problems.length && e.card.choices.every((c, i) => c.id === e.problems[i].id), 'The choices do not match the problems.');
      run.problems = e.problems; run.cards.push(e.card); run.stage = 'choose'; run.status = 'waiting'; break;
    case 'answered': {
      const card = openCard(run);
      need(card && card.id === e.cardId, 'This question is closed.');
      need(e.accountId, 'An answer needs a person.');
      need(card.commit === e.commit, 'The code changed after this question was asked.');
      need(card.choices.some((c) => c.id === e.choiceId), 'That is not one of the choices.');
      need(Date.parse(now) < Date.parse(card.expiresAt), 'This question has expired. Nothing was shipped.');
      card.answer = { choiceId: e.choiceId, accountId: e.accountId, at: now };
      run.status = 'running';
      if (card.kind === 'choose') { run.chosenProblemId = e.choiceId; run.title = run.problems.find((p) => p.id === e.choiceId)!.title; run.stage = 'spec'; }
      else if (card.kind === 'ship') { if (e.choiceId === 'ship') run.stage = 'golive'; else run.status = 'stopped'; }
      else if (e.choiceId === 'retry') { run.attempt += 1; run.stage = 'code'; } else run.status = 'stopped';
      break;
    }
    case 'specified':
      at(run, 'spec'); need(e.requirements.length > 0, 'A spec needs at least one requirement.');
      run.requirements = e.requirements; run.issueKey ??= e.issueKey; run.stage = 'design'; break;
    case 'designed':
      at(run, 'design'); need(e.allowedFiles.length > 0, 'The design names no files.');
      run.allowedFiles = e.allowedFiles; run.stage = 'tests'; break;
    case 'tested':
      at(run, 'tests'); need(/^[0-9a-f]{64}$/.test(e.testsSha) && e.branch, 'The tests were not saved.');
      run.testsSha = e.testsSha; run.branch = e.branch; run.stage = 'code'; break;
    case 'built':
      at(run, 'code'); need(e.attempt === run.attempt, 'This result is from an older try.');
      need(/^[0-9a-f]{40}$/.test(e.commit) && e.commit !== run.commit, 'There is no new commit.');
      run.commit = e.commit; run.pullRequestUrl = e.pullRequestUrl; run.blockedReason = null; run.stage = 'prove'; break;
    case 'proved':
      at(run, 'prove'); need(e.proof.commit === run.commit && e.proof.attempt === run.attempt, 'This proof is for another version.');
      need(!evidence(run).proof, 'This version already has a proof.');
      run.proofs.push(e.proof); break;
    case 'scanned':
      at(run, 'prove'); need(e.security.commit === run.commit, 'This scan is for another version.');
      need(!evidence(run).security, 'This version already has a scan.');
      run.security.push(e.security); break;
    case 'reviewed':
      at(run, 'gather'); need(e.review.commit === run.commit, 'This review is for another version.');
      need(!evidence(run).review, 'This version already has a review.');
      need(e.review.prevHash === (last(run.reviews)?.hash ?? ''), 'This review does not follow the last one.');
      run.reviews.push(e.review); break;
    case 'refused':
      at(run, 'code', 'prove', 'gather'); need(e.attempt === run.attempt, 'This is about an older try.');
      if (run.stage !== 'code') need(problemWith(run), 'Nothing is wrong with this version.');
      back(run, e.reason, e.card); break;
    case 'gathered':
      at(run, 'gather'); need(problemWith(run) === null, 'This version is not ready for a person.');
      need(e.card.kind === 'ship' && e.card.commit === run.commit && e.card.runId === run.id && !e.card.answer, 'The question is for another version.');
      run.cards.push(e.card); run.stage = 'ship'; run.status = 'waiting'; break;
    case 'live':
      at(run, 'golive'); need(e.release.commit === run.commit, 'A different version went live.');
      run.releases.push(e.release); run.stage = 'reply'; break;
    case 'replied': at(run, 'reply'); run.stage = 'watch'; break;
    case 'healthy': at(run, 'watch'); run.stage = 'done'; run.status = 'done'; break;
    case 'undone': {
      // Undo is allowed from the moment it is live, even if a reply failed.
      at(run, 'reply', 'watch'); const r = last(run.releases);
      need(r && !r.undoneAt, 'There is nothing to undo.'); r.undoneAt = now; r.undoReason = e.reason;
      // Undoing the run's own commit is the old behaviour. Undoing the bad release puts the approved version back.
      if (r.commit === run.commit) run.status = 'undone';
      else { run.stage = 'done'; run.status = 'done'; }
      break;
    }
    case 'planted': {
      need(run.judge?.breakIt && run.judge.breakIt.commit === null, 'Break it was not asked.');
      at(run, 'prove', 'gather', 'ship');
      need(/^[0-9a-f]{40}$/.test(e.commit) && e.commit !== run.commit, 'The planted commit is not a new one.');
      run.commit = e.commit;
      run.judge.breakIt.commit = e.commit;
      run.stage = 'prove';
      break;
    }
    case 'released-bad': {
      need(run.judge?.badRelease && run.judge.badRelease.commit === null, 'A bad release was not asked.');
      at(run, 'watch');
      need(/^[0-9a-f]{40}$/.test(e.release.commit) && e.release.commit !== run.commit, 'The bad release is not a new version.');
      run.releases.push(e.release);
      run.judge.badRelease.commit = e.release.commit;
      break;
    }
    case 'blocked': run.status = 'blocked'; run.blockedReason = e.reason; break;
  }
  if (run.stage === 'prove' && run.status === 'running') {
    const { proof, security } = evidence(run);
    if (proof?.verdict === 'passed' && security?.clear) run.stage = 'gather';
  }
  run.updatedAt = now;
  return run;
}

export type Work = 'support' | 'product' | 'design' | 'tests' | 'build' | 'verify' | 'security' | 'send-back' | 'review' | 'ask-to-ship' | 'merge' | 'reply' | 'watch' | 'plant' | 'release-bad';
/** What the Durable Object should do now. Two items means side by side. Empty means wait, or finished. */
export function todo(run: Run): Work[] {
  if (run.status !== 'running' || run.recorded) return [];
  if (run.judge?.breakIt && run.judge.breakIt.commit === null && (run.stage === 'prove' || run.stage === 'gather' || run.stage === 'ship')) return ['plant'];
  if (run.judge?.badRelease && run.judge.badRelease.commit === null) return ['release-bad'];
  const { proof, security, review } = evidence(run), wrong = problemWith(run);
  switch (run.stage) {
    case 'intake': return ['support'];
    case 'spec': return ['product'];
    case 'design': return ['design'];
    case 'tests': return ['tests'];
    case 'code': return ['build'];
    case 'prove':
      // Wait for both, so Engineering hears everything at once.
      if (!proof || !security) return [...(proof ? [] : ['verify' as const]), ...(security ? [] : ['security' as const])];
      return wrong ? ['send-back'] : [];
    case 'gather': return !review ? ['review'] : wrong ? ['send-back'] : ['ask-to-ship'];
    case 'golive': return ['merge'];
    case 'reply': return ['reply'];
    case 'watch': return ['watch'];
    default: return [];
  }
}

export function newRun(o: { id: string; installationId: string; number: number; complaints: Complaint[]; startedBy: string; issueKey: string | null; now: string }): Run {
  need(o.complaints.length > 0, 'There are no customer requests to work on.');
  return { id: o.id, installationId: o.installationId, number: o.number, title: `Run ${o.number}`, stage: 'intake', status: 'running', attempt: 1, issueKey: o.issueKey,
    startedBy: o.startedBy, startedAt: o.now, updatedAt: o.now, complaints: o.complaints, problems: [], chosenProblemId: null, requirements: [], allowedFiles: [], testsSha: null,
    branch: null, commit: null, pullRequestUrl: null, handoffs: [], proofs: [], reviews: [], security: [], cards: [], releases: [], links: [], recorded: false, blockedReason: null,
    judge: { breakIt: null, badRelease: null } };
}
export { canShip };

/** Complaints a finished run fixed and answered stay closed. If that release was undone the run is not done, so they come back. */
export function stillOpen(complaints: Complaint[], runs: Run[]): Complaint[] {
  const fixed = new Set(runs.filter((r) => r.status === 'done' && r.chosenProblemId)
    .flatMap((r) => r.problems.find((p) => p.id === r.chosenProblemId)?.quotes.map((q) => q.issueKey) ?? []));
  return complaints.filter((c) => !fixed.has(c.issueKey));
}
