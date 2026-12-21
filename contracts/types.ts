// Shared contracts. Every part of Durga builds against this file.
// Times are ISO strings in UTC. IDs are opaque strings. `commit` is always a full 40-character hash.

export const DEPARTMENTS = ['support', 'product', 'design', 'engineering', 'quality', 'security', 'release', 'operations'] as const;
export type Department = (typeof DEPARTMENTS)[number];
/** The two hands that serve all departments. */
export const SHARED_HANDS = ['memory', 'chief'] as const;

export const STAGES = [
  'intake', 'choose', 'spec', 'design', 'tests', 'code', 'prove', 'gather', 'ship', 'golive', 'reply', 'watch', 'done',
] as const;
export type Stage = (typeof STAGES)[number];

/** running: agents work. waiting: a person must answer. The rest are final, except `blocked`, which a person can resume. */
export type RunStatus = 'running' | 'waiting' | 'blocked' | 'done' | 'stopped' | 'failed' | 'undone';

export type Verdict = 'passed' | 'failed' | 'not_proven';

export interface Link { product: 'jira' | 'jsm' | 'confluence' | 'bitbucket' | 'loom' | 'shop'; label: string; url: string }

export interface Complaint { issueKey: string; summary: string; text: string; reporterAccountId: string; url: string }

export interface Problem {
  id: string; title: string; summary: string;
  /** Every quote must be an exact substring of the complaint it names. */
  quotes: { issueKey: string; text: string }[];
}

/** One testable rule. */
export interface Requirement { id: string; when: string; then: string }

export interface ModelUse { model: string; family: string; inputTokens: number; outputTokens: number; costUsd: number }

export interface Handoff {
  id: string; runId: string; department: Department; role: 'maker' | 'checker';
  startedAt: string; endedAt: string | null;
  outcome: 'working' | 'accepted' | 'rejected' | 'error';
  received: string; produced: string; reason: string | null;
  links: Link[]; use: ModelUse | null;
}

export interface CheckResult { id: string; requirementIds: string[]; what: string; verdict: Verdict }

export interface Proof {
  commit: string; attempt: number; verdict: Verdict; checks: CheckResult[];
  pramanVersion: string; workshopUrl: string; buildSeconds: number;
  beforeVideoUrl: string | null; afterVideoUrl: string | null; provedAt: string;
}

export interface Review {
  commit: string; verdict: 'ACCEPT' | 'REJECT'; inputsSha: string; defects: string[];
  requirements: { id: string; state: 'SHIPPED' | 'PARTIAL' | 'NOT-BUILT' }[];
  prevHash: string; hash: string; model: string; family: string;
}

export interface SecurityResult { commit: string; clear: boolean; findings: { rule: string; file: string; line: number; note: string; disputed: boolean }[] }

export interface Choice { id: string; label: string; detail: string }

export interface DecisionCard {
  id: string; runId: string; kind: 'choose' | 'ship' | 'ask';
  question: string; choices: Choice[]; proofLine: string; ifNoAnswer: string;
  /** Set for `ship`. An answer counts only for this commit. */
  commit: string | null;
  videoUrl: string | null; createdAt: string; expiresAt: string;
  answer: { choiceId: string; accountId: string; at: string } | null;
}

export interface Release { commit: string; previousCommit: string | null; liveAt: string; undoneAt: string | null; undoReason: string | null }

/** One press of a judge button ("Break it" or "Bad release") on a run. `commit` is null until the work is done. */
export interface JudgeUse { by: string; at: string; commit: string | null }

export interface Run {
  id: string; installationId: string; number: number; title: string;
  stage: Stage; status: RunStatus; attempt: number;
  issueKey: string | null; startedBy: string; startedAt: string; updatedAt: string;
  complaints: Complaint[]; problems: Problem[]; chosenProblemId: string | null;
  requirements: Requirement[]; allowedFiles: string[]; testsSha: string | null;
  branch: string | null; commit: string | null; pullRequestUrl: string | null;
  handoffs: Handoff[]; proofs: Proof[]; reviews: Review[]; security: SecurityResult[];
  cards: DecisionCard[]; releases: Release[]; links: Link[];
  /** True only for a replay of an old run. The page must show "Recorded run". */
  recorded: boolean;
  blockedReason: string | null;
  /** What the judge buttons have done. Missing on old saved runs means neither was used. */
  judge?: { breakIt: JudgeUse | null; badRelease: JudgeUse | null };
}

/** Signed message from a workshop job to the Worker. */
export interface Callback {
  callbackId: string; runId: string; installationId: string; attempt: number;
  kind: 'built' | 'proved'; expiresAt: string; payload: unknown;
}
