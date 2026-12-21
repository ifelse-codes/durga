// What the dashboard, the ticket panel and the Rovo tools may ask for. The signed token says who is asking.
// A person sees a run only if Jira shows them every ticket in it, and may act on it only if Jira lets them edit those tickets.
import type { Connection, CostRow, Limits, MemoryEntry, Overview, Reply, RunSummary } from '../../contracts/api.ts';
import type { Complaint, Run } from '../../contracts/types.ts';
import type { Caller } from './fit.ts';
import { isJiraApi, openRequests } from './jira.ts';
import { whyOf } from './why.ts';

type Answered = { run: Run } | { refused: string };
export interface Desk {
  getRun(id: string): Promise<Run | null>;
  currentRun(): Promise<Run | null>;
  listRuns(): Promise<RunSummary[]>;
  memories(): Promise<MemoryEntry[]>;
  costs(): Promise<CostRow[]>;
  connections(): Promise<Connection[]>;
  runOfCard(cardId: string): Promise<string | null>;
  startRun(o: { installationId: string; complaints: Complaint[]; startedBy: string; issueKey: string | null }): Promise<Answered>;
  answerCard(o: { cardId: string; choiceId: string; commit: string | null; accountId: string }): Promise<Answered>;
  stopRun(runId: string): Promise<Answered>;
  breakIt(o: { runId: string; accountId: string }): Promise<Answered>;
  resume(o: { runId: string; accountId: string }): Promise<Answered>;
  badRelease(o: { runId: string; accountId: string }): Promise<Answered>;
  overview(): Promise<{ limits: Limits; shop: { url: string; liveCommit: string | null; healthy: boolean | null; checkedAt: string | null } | null }>;
}
const no = (code: string, message: string): Reply<never> => ({ ok: false, error: { code, message } });
const HIDDEN = no('hidden', 'You cannot see the requests behind this run, so it is hidden.');
const KEY = /^[A-Z][A-Z0-9_]{0,15}-\d{1,9}$/;
const text = (v: unknown, max = 100): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
export const ticketsIn = (run: Pick<Run, 'complaints' | 'issueKey'>): string[] => [...new Set([...run.complaints.map((c) => c.issueKey), ...(run.issueKey ? [run.issueKey] : [])])];

/** Asks Jira as the person. Anything but a clear yes counts as no. */
export function eyes(base: string | null, token: string | null, http: typeof fetch = (...a) => fetch(...a), siteUrl: string | null = null) {
  const headers = { authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json' };
  return {
    async visible(keys: string[]): Promise<Set<string>> {
      const ask = [...new Set(keys)].filter((k) => KEY.test(k)).slice(0, 100);
      if (!ask.length || !token || !isJiraApi(base)) return new Set();
      const r = await http(`${base}/rest/api/3/issue/bulkfetch`, { method: 'POST', redirect: 'manual', headers, body: JSON.stringify({ issueIdsOrKeys: ask, fields: ['summary'] }) });
      if (!r.ok) { await r.body?.cancel(); console.warn('Checking tickets failed', r.status); return new Set(); }
      return new Set(((await r.json()) as any)?.issues?.map((i: any) => i?.key) ?? []);
    },
    requests: () => openRequests(base, token, siteUrl, http),
    async mayEdit(key: string): Promise<boolean> {
      if (!KEY.test(key) || !token || !isJiraApi(base)) return false;
      const r = await http(`${base}/rest/api/3/mypermissions?issueKey=${key}&permissions=EDIT_ISSUES`, { headers, redirect: 'manual' });
      if (!r.ok) { await r.body?.cancel(); return false; }
      return ((await r.json()) as any)?.permissions?.EDIT_ISSUES?.havePermission === true;
    },
  };
}
const sees = (seen: Set<string>, keys: string[]) => keys.length > 0 && keys.every((k) => seen.has(k));

/** Whether each judge button can be pressed now, with a plain-sentence reason when it cannot. */
export function judgeButtons(run: Run | null, liveCommit: string | null): Pick<Overview, 'breakIt' | 'badRelease'> {
  const off = (reason: string) => ({ enabled: false, reason });
  const breakReason = 'Break it works while a change is being proved or waits for a swipe.';
  const badReason = 'Bad release works after a run is live and healthy.';
  if (!run) return { breakIt: off(breakReason), badRelease: off(badReason) };
  const over = run.status === 'done' || run.status === 'stopped' || run.status === 'failed' || run.status === 'undone';
  const breakIt = run.judge?.breakIt ? off('Already used in this run.')
    : run.commit !== null && !over && (run.stage === 'prove' || run.stage === 'gather' || run.stage === 'ship') ? { enabled: true, reason: '' }
    : off(breakReason);
  const rel = run.releases.at(-1);
  const badRelease = run.judge?.badRelease ? off('Already used in this run.')
    : run.status === 'done' && run.commit !== null && rel && rel.commit === run.commit && rel.undoneAt === null && liveCommit === run.commit ? { enabled: true, reason: '' }
    : off(badReason);
  return { breakIt, badRelease };
}

export async function handleApi(body: any, caller: Caller, desk: Desk, look: ReturnType<typeof eyes>): Promise<Reply<unknown>> {
  const accountId = caller.accountId, p = body?.payload ?? {};
  if (!accountId) return no('no-person', 'Please sign in to Jira first.');
  const open = async (id: unknown): Promise<Run | null> => {
    const run = text(id) ? await desk.getRun(id) : null;
    return run && sees(await look.visible(ticketsIn(run)), ticketsIn(run)) ? run : null;
  };
  /** Runs one action for somebody who may edit every ticket in the run. */
  const act = async (run: Run | null, go: () => Promise<Answered>): Promise<Reply<unknown>> => {
    if (!run) return HIDDEN;
    if (!(await Promise.all(ticketsIn(run).map((k) => look.mayEdit(k)))).every(Boolean)) return no('not-allowed', 'You can see this run, but only people who can edit its tickets can decide.');
    const r = await go();
    return 'run' in r ? { ok: true, data: r.run } : no('refused', r.refused);
  };
  const list = async (): Promise<RunSummary[]> => {
    const runs = await desk.listRuns(), seen = await look.visible(runs.flatMap((r) => r.tickets));
    return runs.filter((r) => sees(seen, r.tickets));
  };
  /** Keeps only what belongs to a run this person may see. */
  const mine = async <T extends { runId: string }>(all: T[]): Promise<T[]> => { const ids = new Set((await list()).map((r) => r.id)); return all.filter((x) => ids.has(x.runId)); };

  switch (body?.name) {
    case 'listRuns': return { ok: true, data: await list() };
    case 'getRecordedRun': {
      // The newest finished run this person may see, as a replay: marked recorded, so nothing can change or ship it.
      const done = (await list()).find((r) => r.status === 'done' && !r.recorded);
      const run = done ? await desk.getRun(done.id) : null;
      return { ok: true, data: run ? { ...run, recorded: true } : null };
    }
    case 'getRun': { const run = await open(p.runId); return run ? { ok: true, data: run } : HIDDEN; }
    case 'getWhy': { const run = await open(p.runId); return run ? { ok: true, data: whyOf(run) } : HIDDEN; }
    case 'getMemory': return { ok: true, data: await mine(await desk.memories()) };
    case 'getCosts': return { ok: true, data: { rows: await mine(await desk.costs()), limits: (await desk.overview()).limits } };
    case 'getSetup': return { ok: true, data: { connections: await desk.connections(), sampleDataReady: false, canSetUp: false, cannotReason: 'Durga sets itself up. Nothing to do here yet.' } };
    case 'getOverview': {
      const [recent, state, raw] = await Promise.all([list(), desk.overview(), desk.currentRun()]);
      const current = raw && recent.some((r) => r.id === raw.id) ? raw : null;
      return { ok: true, data: { current, recent, ...state, sampleDataReady: false, ...judgeButtons(current, state.shop?.liveCommit ?? null) } };
    }
    case 'answerCard': {
      if (!text(p.cardId) || !text(p.choiceId) || !(p.commit === null || /^[0-9a-f]{40}$/.test(p.commit))) return no('bad-request', 'That answer was not understood. Please reload the page.');
      const run = await open(await desk.runOfCard(p.cardId));
      return act(run, () => desk.answerCard({ cardId: p.cardId, choiceId: p.choiceId, commit: p.commit, accountId }));
    }
    case 'startRun': {
      const found = await look.requests();
      if (!Array.isArray(found)) return no('refused', found.refused);
      if (found.length < 1) return no('refused', 'There are no open customer requests. Add sample complaints first.');
      // Only requests this person may also edit, so nobody starts work on tickets they could not answer.
      const ok = await Promise.all(found.map((c) => look.mayEdit(c.issueKey)));
      const complaints = found.filter((_, i) => ok[i]);
      if (!complaints.length) return no('not-allowed', 'You can see these requests, but only people who can edit them can start work.');
      const r = await desk.startRun({ installationId: caller.installationId, complaints, startedBy: accountId, issueKey: null });
      return 'run' in r ? { ok: true, data: r.run } : no('refused', r.refused);
    }
    case 'stopRun': { const run = await open(p.runId); return act(run, () => desk.stopRun(run!.id)); }
    case 'breakIt': {
      if (!text(p.runId)) return no('bad-request', 'That request was not understood. Please reload the page.');
      const run = await open(p.runId);
      return act(run, () => desk.breakIt({ runId: p.runId, accountId }));
    }
    case 'badRelease': {
      if (!text(p.runId)) return no('bad-request', 'That request was not understood. Please reload the page.');
      const run = await open(p.runId);
      return act(run, () => desk.badRelease({ runId: p.runId, accountId }));
    }
    case 'resume': {
      if (!text(p.runId)) return no('bad-request', 'That request was not understood. Please reload the page.');
      const run = await open(p.runId);
      return act(run, () => desk.resume({ runId: p.runId, accountId }));
    }
    default: return no('not-ready', 'Durga cannot do that yet.');
  }
}
