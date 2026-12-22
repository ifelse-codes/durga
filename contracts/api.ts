// What the dashboard may ask for. Each key is a Forge resolver function: invoke(key, payload).
// Every reply is { ok: true, data } or { ok: false, error: { code, message } }. `message` is plain English, safe to show.
import type { Department, Link, Run, RunStatus, Stage, Verdict } from './types.ts';

export type Reply<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

export interface RunSummary {
  id: string; number: number; title: string; stage: Stage; status: RunStatus; startedAt: string; updatedAt: string;
  issueKey: string | null; proof: Verdict | null; recorded: boolean;
  /** Every ticket this run works on. */
  tickets: string[];
}
export interface Connection {
  id: 'jira' | 'jsm' | 'confluence' | 'bitbucket' | 'loom' | 'ai' | 'shop' | 'frontdoor';
  name: string; state: 'ok' | 'problem' | 'unknown'; detail: string; checkedAt: string | null;
  /** A page the person can open to check this service, when there is one. */
  url?: string | null;
}
export interface Limits { runsToday: number; runsPerDay: number; aiUsdToday: number; aiUsdPerDay: number; cardsToday: number; cardsPerDay: number }

export interface Overview {
  /** The newest run that is not finished, or else the newest run. Null on an empty site. */
  current: Run | null;
  recent: RunSummary[]; limits: Limits; sampleDataReady: boolean;
  shop: { url: string; liveCommit: string | null; healthy: boolean | null; checkedAt: string | null } | null;
  /** Whether each judge button can be used now. `reason` explains a disabled one. */
  breakIt: { enabled: boolean; reason: string }; badRelease: { enabled: boolean; reason: string };
}
export interface MemoryEntry { id: string; kind: 'decision' | 'lesson'; title: string; body: string; at: string; runId: string; department: Department; links: Link[] }
export interface WhyStep { label: string; detail: string; at: string; link: Link | null }
export interface CostRow { runId: string; number: number; title: string; aiUsd: number; buildMinutes: number; inputTokens: number; outputTokens: number; at: string }

export interface ContextPerson { accountId: string; name: string }
export interface ContextTeam { id: string; name: string }
export interface ContextGoal { id: string; name: string; url: string | null }
export interface RunContext {
  owner: ContextPerson | null;
  teams: ContextTeam[];
  goals: ContextGoal[];
  available: boolean;
  reason: string | null;
}
export interface Api {
  getOverview: { in: {}; out: Overview };
  getRun: { in: { runId: string }; out: Run };
  listRuns: { in: {}; out: RunSummary[] };
  /** Refused unless `commit` is the commit the card was shown for. */
  answerCard: { in: { cardId: string; choiceId: string; commit: string | null }; out: Run };
  stopRun: { in: { runId: string }; out: Run };
  breakIt: { in: { runId: string }; out: Run };
  /** A blocked run goes on from the step that stopped. Needs edit permission on its tickets. */
  resume: { in: { runId: string }; out: Run };
  badRelease: { in: { runId: string }; out: Run };
  getMemory: { in: {}; out: MemoryEntry[] };
  getWhy: { in: { runId: string }; out: WhyStep[] };
  getContext: { in: { runId: string }; out: RunContext };
  getCosts: { in: {}; out: { rows: CostRow[]; limits: Limits } };
  getSetup: { in: {}; out: { connections: Connection[]; sampleDataReady: boolean; canSetUp: boolean; cannotReason: string } };
  addSampleData: { in: {}; out: { complaints: number } };
  startRun: { in: {}; out: Run };
  /** A read-only replay of the newest finished run this person may see, marked recorded. Null if none. */
  getRecordedRun: { in: {}; out: Run | null };
}
