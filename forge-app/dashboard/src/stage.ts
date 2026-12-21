// Stage and status words, and how a run's position maps onto the eight rooms.
import type { Department, Run, RunStatus, Stage } from '../../../contracts/types.ts';

export const STAGE_WORDS: Record<Stage, string> = {
  intake: 'Intake',
  choose: 'Choose',
  spec: 'Spec',
  design: 'Design',
  tests: 'Tests',
  code: 'Code',
  prove: 'Prove',
  gather: 'Gather',
  ship: 'Ship',
  golive: 'Go live',
  reply: 'Reply',
  watch: 'Watch',
  done: 'Done',
};

export const STATUS_WORDS: Record<RunStatus, string> = {
  running: 'Working',
  waiting: 'Waiting for you',
  blocked: 'Blocked',
  done: 'Done',
  stopped: 'Stopped',
  failed: 'Failed',
  undone: 'Undone, the old version is back',
};

/** Rooms in clockwise order around the floor. */
export const FLOOR_ORDER: readonly Department[] = [
  'support', 'product', 'design', 'engineering',
  'quality', 'security', 'release', 'operations',
];

/** The room (or rooms) that own a given stage. Quality and Security share tests and proof. */
export const STAGE_ROOMS: Record<Stage, readonly Department[]> = {
  intake: ['support'],
  choose: ['support'],
  spec: ['product'],
  design: ['design'],
  tests: ['quality', 'security'],
  code: ['engineering'],
  prove: ['quality', 'security'],
  gather: ['engineering'],
  ship: ['release'],
  golive: ['operations'],
  reply: ['support'],
  watch: ['operations'],
  done: [],
};

export function stageWord(stage: Stage): string {
  return STAGE_WORDS[stage];
}

export function statusWord(status: RunStatus): string {
  return STATUS_WORDS[status];
}

/** A run is actively working or waiting for a person while its status is one of these. */
export function isActive(status: RunStatus): boolean {
  return status === 'running' || status === 'waiting' || status === 'blocked';
}

export function isFinal(status: RunStatus): boolean {
  return !isActive(status);
}

/** Rooms the run occupies right now, in floor order. Empty when the run is finished. */
export function runRooms(run: Run): Department[] {
  if (isFinal(run.status)) return [];
  return STAGE_ROOMS[run.stage].filter((d) => FLOOR_ORDER.includes(d));
}

/** A short phrase for what a room is doing at a stage. */
export const JOB_WORDS: Record<Stage, string> = {
  intake: 'Reading the complaint',
  choose: 'Picking the problem',
  spec: 'Writing the spec',
  design: 'Designing the fix',
  tests: 'Writing the tests',
  code: 'Writing the fix',
  prove: 'Proving the fix',
  gather: 'Gathering evidence',
  ship: 'Shipping the fix',
  golive: 'Going live',
  reply: 'Replying to the customer',
  watch: 'Watching the shop',
  done: 'Done',
};

/** True when the latest proof or review failed, meaning the work went back to Engineering. */
export function isRejected(run: Run): boolean {
  const proof = run.proofs[run.proofs.length - 1];
  const review = run.reviews[run.reviews.length - 1];
  return Boolean(
    (proof && (proof.verdict === 'failed' || proof.verdict === 'not_proven')) ||
      (review && review.verdict === 'REJECT'),
  );
}

/** The plain reason a blocked, failed or stopped run gave, or null. */
export function stopReason(run: Pick<Run, 'status' | 'blockedReason'>): string | null {
  if (run.status !== 'blocked' && run.status !== 'failed' && run.status !== 'stopped') return null;
  const reason = run.blockedReason;
  return reason && reason.trim() ? reason : null;
}

/** The visual tone of the run's status: a person is needed, done, or quiet. */
export function statusTone(run: Pick<Run, 'status'>): 'person' | 'ok' | 'muted' {
  if (needsPerson(run.status)) return 'person';
  if (run.status === 'done') return 'ok';
  return 'muted';
}

/** The plain reason the work was sent back, or null. */
export function rejectReason(run: Run): string | null {
  const proof = run.proofs[run.proofs.length - 1];
  const review = run.reviews[run.reviews.length - 1];
  if (proof && proof.verdict === 'failed') {
    const check = proof.checks.find((c) => c.verdict === 'failed');
    return check ? check.what : 'The proof failed.';
  }
  if (proof && proof.verdict === 'not_proven') return 'The proof was not proven.';
  if (review && review.verdict === 'REJECT') {
    return review.defects[0] ?? 'The reviewer rejected it.';
  }
  return null;
}

/** True when a person must act for the run to go on. */
export function needsPerson(status: RunStatus): boolean {
  return status === 'waiting' || status === 'blocked';
}

/** The rooms the work has already been through, in floor order. */
export function traveledRooms(run: Run): Department[] {
  const visited = new Set<Department>();
  for (const h of run.handoffs) visited.add(h.department);
  for (const d of runRooms(run)) visited.add(d);
  return FLOOR_ORDER.filter((d) => visited.has(d));
}

/** The header status line: status first, the stage only while agents are working. */
export function stageInWords(run: Run): string {
  if (run.status === 'undone') return 'Undone, the old version is back';
  if (run.status === 'waiting') return 'Waiting for you';
  if (run.status === 'blocked') return 'Blocked';
  if (run.status === 'stopped') return 'Stopped';
  if (run.status === 'failed') return 'Failed';
  if (run.status === 'done') return 'Done';
  if (isRejected(run) && run.status === 'running') return 'Back in Engineering';
  return stageWord(run.stage);
}

/** The same line for a run summary, which carries stage and status only. */
export function summaryStage(summary: { stage: Stage; status: RunStatus }): string {
  if (summary.status === 'undone') return 'Undone, the old version is back';
  if (summary.status === 'waiting') return 'Waiting for you';
  if (summary.status === 'blocked') return 'Blocked';
  if (summary.status === 'stopped') return 'Stopped';
  if (summary.status === 'failed') return 'Failed';
  return stageWord(summary.stage);
}
