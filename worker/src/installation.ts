// One Durable Object per installation. Nothing in here is ever shared between installations.
// It moves runs forward: wake up, do one piece of work, save, repeat. A crash loses at most one step, which is done again.
import type { Department, Handoff, Run } from '../../contracts/types.ts';
import type { Connection, CostRow, Limits, MemoryEntry, Overview, RunSummary } from '../../contracts/api.ts';
import type { Incoming, Task, TaskState } from './a2a.ts';
import { apply, NotAllowed, newRun, stillOpen, todo, type Event, type Work } from './engine.ts';
import { ticketsIn } from './api.ts';
import { costsOf } from './costs.ts';
import { decisionsOf, Memory } from './memory.ts';
import { whyOf } from './why.ts';
import { BudgetSpent, PER_DAY } from './gateway.ts';
import type { Env } from './index.ts';
import type { Job, JobKind } from './jobs.ts';
import { Ledger, type Row } from './ledger.ts';
import { perform, Stuck, takeBuild, takeProof, type Kit, type Notes } from './steps.ts';

export const RUNS_PER_DAY = 25;
const MAX_STEP_TRIES = 4;
const DEPARTMENT: Record<Work, [Department, Handoff['role']]> = { support: ['support', 'maker'], product: ['product', 'maker'], design: ['design', 'maker'], tests: ['quality', 'maker'], build: ['engineering', 'maker'],
  verify: ['quality', 'checker'], security: ['security', 'checker'], 'send-back': ['quality', 'checker'], review: ['release', 'checker'], 'ask-to-ship': ['release', 'maker'], merge: ['release', 'maker'], reply: ['support', 'maker'], watch: ['operations', 'checker'],
  plant: ['quality', 'checker'], 'release-bad': ['operations', 'maker'] };
const DOING: Record<Work, string> = { support: 'Reading the requests', product: 'Writing the spec', design: 'Planning the change', tests: 'Writing the tests first', build: 'Writing the fix', verify: 'Proving the fix', security: 'Scanning the change',
  'send-back': 'Sending it back', review: 'Reviewing the change', 'ask-to-ship': 'Getting your card ready', merge: 'Going live', reply: 'Replying to customers', watch: 'Watching the live shop', plant: 'Planting the customer bug', 'release-bad': 'Shipping the bad release' };
const ENDED: Partial<Record<Run['status'], [string, string]>> = { done: ['TASK_STATE_COMPLETED', 'Done. The fix is live and the customers have a reply.'], stopped: ['TASK_STATE_CANCELED', 'Stopped. Nothing more will happen.'],
  undone: ['TASK_STATE_FAILED', 'The release was undone. The old version is back.'], blocked: ['TASK_STATE_FAILED', 'Durga got stuck. Open the dashboard for the reason.'], // Jira pauses an input-required task until somebody replies in its chat and then ignores later call-backs
  // (seen live: run 11 stayed "Needs input" after it shipped). The person answers on the Decisions page, so the task stays working.
  waiting: ['TASK_STATE_WORKING', 'Durga needs a person: open the Durga app in Jira, Decisions. This updates when the run ends.'] };

export type Answered = { run: Run } | { refused: string };

export abstract class Runner extends Ledger {
  private readonly memory: Memory;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, number INTEGER NOT NULL UNIQUE, day TEXT NOT NULL, status TEXT NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notes (run_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (run_id, key));
      CREATE TABLE IF NOT EXISTS work (key TEXT PRIMARY KEY, run_id TEXT NOT NULL, what TEXT NOT NULL, tries INTEGER NOT NULL, next_at INTEGER NOT NULL, started_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS handoffs (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    this.memory = new Memory(this.ctx.storage.sql as never);
  }
  /** Tests make these short. */
  protected jobMs = 20 * 60_000;
  protected retryMs = 5_000;
  /** What a step may use. Everything outside this object goes through it. */
  protected abstract kit(run: Run): Kit;

  protected rows(sql: string, ...args: SqlStorageValue[]): Row[] { return this.ctx.storage.sql.exec<Row>(sql, ...args).toArray(); }
  protected setting(key: string): string | null { return (this.one('SELECT value FROM settings WHERE key = ?', key)?.value as string | undefined) ?? null; }
  protected setSetting(key: string, value: string): void { this.ctx.storage.sql.exec('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value); }
  private read(body: string): Run { const run = JSON.parse(body) as Run; run.judge ??= { breakIt: null, badRelease: null }; return run; }
  private load(id: string): Run | null { const r = this.one('SELECT body FROM runs WHERE id = ?', id); return r ? this.read(r.body as string) : null; }
  private async save(run: Run): Promise<void> {
    this.ctx.storage.sql.exec('UPDATE runs SET status = ?, body = ? WHERE id = ?', run.status, JSON.stringify({ ...run, handoffs: [] }), run.id);
    for (const e of decisionsOf(run)) this.memory.add(e);
    const said = ENDED[run.status] ?? ['TASK_STATE_WORKING', 'Durga is working on it.'];
    const message = run.status === 'blocked' && run.blockedReason ? `Durga stopped. ${run.blockedReason}` : said[1];
    for (const t of this.rows(`SELECT id FROM tasks WHERE run_id = ? AND (state = 'TASK_STATE_WORKING' OR state = 'TASK_STATE_INPUT_REQUIRED') AND (state <> ? OR message <> ?)`, run.id, said[0], message)) await this.setTask(t.id as string, said[0] as TaskState, message);
  }
  /** A message from Jira. A new task starts a run. A message on an open run gets the run's own state. */
  async assign(m: Incoming, installationId: string, ticket: Run['complaints'][number] | { refused: string } | null): Promise<Task> {
    const task = await this.receive(m);
    if (task.runId) { const run = this.load(task.runId); if (run) await this.save(run); return task; }
    const no = !ticket ? 'Durga fixes customer complaints. On a service desk request, choose Start work and pick Durga under Agent sessions to start a run on it, or open the Durga app in Jira: the Floor shows what it is working on, Proof shows why a change shipped, Memory what it learned and Costs what it spent.' : 'refused' in ticket ? ticket.refused : null;
    const r = no ? { refused: no } : await this.startRun({ installationId, complaints: [ticket as Run['complaints'][number]], startedBy: m.accountId, issueKey: null, taskId: task.id });
    if ('refused' in r) await this.setTask(task.id, 'TASK_STATE_FAILED', r.refused);
    // Jira asks for a working task first. The outcome follows by call-back.
    return task;
  }
  /** Jira's cancel button is the stop button. */
  override async cancel(taskId: string, accountId: string): Promise<Task | 'final' | null> {
    const t = await this.find(taskId, accountId);
    if (t?.runId) await this.stopRun(t.runId);
    const after = await super.cancel(taskId, accountId);
    return after === 'final' && t && t.state !== 'TASK_STATE_CANCELED' ? ((await this.find(taskId, accountId))?.state === 'TASK_STATE_CANCELED' ? this.find(taskId, accountId) : 'final') : after;
  }
  /** Where the Forge app listens for writes. Only the app itself may set this. */
  async connectForge(url: string): Promise<{ ready: boolean }> {
    this.setSetting('forgeUrl', url); this.setSetting('connectedAt', new Date().toISOString());
    if (!this.setting('slug')) { this.setSetting('setupTries', '0'); await this.wake(); }
    return { ready: this.setting('slug') !== null };
  }
  abstract overview(): Promise<Pick<Overview, 'limits' | 'shop'>>;
  abstract connections(): Promise<Connection[]>;
  async memories(): Promise<MemoryEntry[]> { return this.memory.list(); }
  async costs(): Promise<CostRow[]> { return costsOf(this.rows('SELECT body FROM runs ORDER BY number DESC LIMIT 50').map((x) => this.show(JSON.parse(x.body as string) as Run))); }
  /** After a run is over: write down the lesson, then refresh the handbook page. If either fails three times it is skipped. The run itself never changes. */
  private async reflect(): Promise<number | null> {
    const last = (k: string) => `after:${k}`;
    for (const x of this.rows(`SELECT id, body FROM runs WHERE status IN ('done','undone') ORDER BY number DESC LIMIT 5`)) {
      const s: { step: 'lesson' | 'page' | 'over'; tries: number; at: number } = JSON.parse(this.setting(last(x.id as string)) ?? '{"step":"lesson","tries":0,"at":0}');
      if (s.step === 'over') continue;
      if (s.at > Date.now()) return s.at;
      const run = this.show(JSON.parse(x.body as string) as Run), keep = (n: typeof s) => this.setSetting(last(run.id), JSON.stringify(n)), next = s.step === 'lesson' ? 'page' as const : 'over' as const;
      if (run.recorded || s.tries >= 3) { keep({ step: next, tries: 0, at: 0 }); return Date.now(); }
      const at = Date.now() + this.retryMs * 3 ** s.tries;
      keep({ step: s.step, tries: s.tries + 1, at }); // written first, so a crash still counts as a try
      try {
        const kit = this.kit(run), now = new Date().toISOString();
        if (s.step === 'lesson') {
          const r = await kit.departments.lesson({ title: run.title, whatHappened: whyOf(run).map((w) => `${w.label}: ${w.detail}`), undone: run.status === 'undone' }, kit.ask);
          if (r.value) this.memory.add({ id: `${run.id}:lesson`, kind: 'lesson', title: r.value.title, body: r.value.body, at: now, runId: run.id, department: 'operations', links: [] });
          else console.warn('No lesson was accepted for a run');
        } else {
          const runs = this.rows('SELECT body FROM runs ORDER BY number DESC LIMIT 20').map((y) => JSON.parse(y.body as string) as Run).map((r) => ({ id: r.id, number: r.number, title: r.title, status: r.status, blockedReason: r.blockedReason, pullRequestUrl: r.pullRequestUrl, releases: r.releases, links: r.links, proofs: r.proofs.map(({ attempt, verdict, workshopUrl, checks }) => ({ attempt, verdict, workshopUrl, checks })) }));
          await kit.atlassian.publish(`page:${run.id}`, { entries: this.memory.list(), runs, updatedAt: now });
          this.setSetting('handbookAt', now);
        }
        keep({ step: next, tries: 0, at: 0 }); return Date.now();
      } catch (e) {
        console.error('After-work failed', s.step, s.tries + 1, (e as Error).name);
        if (e instanceof BudgetSpent) { keep({ step: next, tries: 0, at: 0 }); return Date.now(); }
        return at;
      }
    }
    return null;
  }
  /** Gets the installation ready. Returns only when it is. */
  protected abstract setUp(): Promise<void>;
  private async prepare(): Promise<number | null> {
    if (!this.setting('forgeUrl') || this.setting('slug')) return null;
    const tries = Number(this.setting('setupTries') ?? 0) + 1;
    if (tries > 5) return null; // the next connection from the app starts again
    this.setSetting('setupTries', String(tries));
    try { await this.setUp(); console.log('An installation is ready'); return null; } catch (e) { console.error('Setup failed', tries, (e as Error).name, (e as Error).message); return Date.now() + this.retryMs * 3 ** tries; }
  }
  /** The run with everything a person may see, including who is working right now. */
  private show(run: Run): Run {
    const done: Handoff[] = this.rows('SELECT body FROM handoffs WHERE run_id = ? ORDER BY at, rowid', run.id).map((r) => JSON.parse(r.body as string));
    // Somebody is working only while the run is running. A blocked or finished run shows nobody at work.
    const keys = new Set(run.status === 'running' ? todo(run).map((w) => this.key(run, w)) : []);
    const now: Handoff[] = this.rows('SELECT * FROM work WHERE run_id = ?', run.id).filter((r) => keys.has(r.key as string)).map((r) => {
      const [department, role] = DEPARTMENT[r.what as Work];
      return { id: `now:${r.key}`, runId: run.id, department, role, startedAt: r.started_at as string, endedAt: null, outcome: 'working', received: DOING[r.what as Work], produced: '', reason: null, links: [], use: null };
    });
    return { ...run, handoffs: [...done, ...now] };
  }
  private key(run: Run, work: string): string { return [run.id, work, run.attempt, run.commit ?? '-'].join(':'); }

  /** One run at a time, because an installation has one shop. A question nobody answered in time frees the place. */
  private async active(): Promise<Run | null> {
    const r = this.one(`SELECT body FROM runs WHERE status IN ('running','waiting') ORDER BY number LIMIT 1`);
    if (!r) return null;
    const run = this.read(r.body as string), card = run.cards.at(-1);
    if (run.status === 'waiting' && card && Date.parse(card.expiresAt) < Date.now()) { await this.save(apply(run, { type: 'stopped' }, new Date().toISOString())); return null; }
    return run;
  }
  async startRun(o: { installationId: string; complaints: Run['complaints']; startedBy: string; issueKey: string | null; taskId?: string }): Promise<Answered> {
    const busy = await this.active();
    if (busy) return { refused: `Run ${busy.number} is still going. Finish or stop it first.` };
    const now = new Date().toISOString(), day = now.slice(0, 10);
    if (Number(this.one('SELECT COUNT(*) AS n FROM runs WHERE day = ?', day)!.n) >= RUNS_PER_DAY) return { refused: `Today's ${RUNS_PER_DAY} runs are used up. You can still watch the recorded run.` };
    if (!o.complaints.length) return { refused: 'There are no open customer requests to work on.' };
    const open = stillOpen(o.complaints, this.rows('SELECT body FROM runs').map((r) => this.read(r.body as string)));
    if (!open.length) return { refused: 'Every open customer request was already fixed and answered by a finished run.' };
    o = { ...o, complaints: open };
    const number = Number(this.one('SELECT COALESCE(MAX(number),0) + 1 AS n FROM runs')!.n);
    const run = newRun({ id: crypto.randomUUID(), installationId: o.installationId, number, complaints: o.complaints, startedBy: o.startedBy, issueKey: o.issueKey, now });
    this.ctx.storage.sql.exec('INSERT INTO runs (id, number, day, status, body) VALUES (?,?,?,?,?)', run.id, number, day, run.status, JSON.stringify(run));
    if (o.taskId) this.ctx.storage.sql.exec('UPDATE tasks SET run_id = ? WHERE id = ? AND owner = ? AND run_id IS NULL', run.id, o.taskId, o.startedBy);
    await this.wake();
    return { run: this.show(run) };
  }
  async getRun(id: string): Promise<Run | null> { const r = this.load(id); return r && this.show(r); }
  async currentRun(): Promise<Run | null> { await this.nudge(); const r = (await this.active()) ?? (this.one('SELECT id FROM runs ORDER BY number DESC LIMIT 1') as any); return r ? this.getRun(r.id) : null; }
  async listRuns(): Promise<RunSummary[]> {
    return this.rows('SELECT body FROM runs ORDER BY number DESC LIMIT 50').map((x) => JSON.parse(x.body as string) as Run).map((r) => ({ id: r.id, number: r.number, title: r.title, stage: r.stage, status: r.status,
      startedAt: r.startedAt, updatedAt: r.updatedAt, issueKey: r.issueKey, proof: r.proofs.at(-1)?.verdict ?? null, recorded: r.recorded, tickets: ticketsIn(r) }));
  }
  async runOfCard(cardId: string): Promise<string | null> { return this.rows('SELECT body FROM runs ORDER BY number DESC LIMIT 50').map((x) => JSON.parse(x.body as string) as Run).find((r) => r.cards.some((c) => c.id === cardId))?.id ?? null; }
  protected limits(): Limits {
    const day = new Date().toISOString().slice(0, 10), n = (sql: string) => Number(this.one(sql, day)!.n);
    const cards = this.rows('SELECT body FROM runs ORDER BY number DESC LIMIT 50').flatMap((x) => (JSON.parse(x.body as string) as Run).cards).filter((c) => c.createdAt.startsWith(day)).length;
    return { runsToday: n('SELECT COUNT(*) AS n FROM runs WHERE day = ?'), runsPerDay: RUNS_PER_DAY, aiUsdToday: n('SELECT COALESCE(SUM(micro_usd),0) AS n FROM spend WHERE day = ?') / 1e6, aiUsdPerDay: PER_DAY / 1e6, cardsToday: cards, cardsPerDay: RUNS_PER_DAY * 2 };
  }
  /** `accountId` must come from a verified Forge token, never from the request itself. */
  async answerCard(o: { cardId: string; choiceId: string; commit: string | null; accountId: string }): Promise<Answered> {
    const r = this.rows(`SELECT body FROM runs WHERE status = 'waiting'`).map((x) => this.read(x.body as string)).find((x) => x.cards.at(-1)?.id === o.cardId);
    return r ? this.act(r, { type: 'answered', ...o }) : { refused: 'This question is closed.' };
  }
  async stopRun(runId: string): Promise<Answered> { const r = this.load(runId); return r ? this.act(r, { type: 'stopped' }) : { refused: 'That run was not found.' }; }
  /** The judge buttons only work on the newest run. The account comes from the token, never the payload. */
  private async newestOnly(runId: string): Promise<Run | { refused: string }> {
    const r = this.load(runId);
    if (!r) return { refused: 'That run was not found.' };
    const newest = this.one('SELECT id FROM runs ORDER BY number DESC LIMIT 1');
    return newest?.id === r.id ? r : { refused: 'Only the newest run can do this.' };
  }
  async breakIt(o: { runId: string; accountId: string } | string, accountId?: string): Promise<Answered> {
    const runId = typeof o === 'string' ? o : o.runId, by = typeof o === 'string' ? accountId ?? '' : o.accountId;
    const r = await this.newestOnly(runId);
    return 'refused' in r ? r : this.act(r, { type: 'break-asked', accountId: by });
  }
  async resume(o: { runId: string; accountId: string }): Promise<Answered> {
    const r = await this.newestOnly(o.runId);
    if ('refused' in r) return r;
    if (r.status !== 'blocked') return { refused: 'Only a blocked run can be resumed.' };
    if (!o.accountId) return { refused: 'A person is needed to resume it.' };
    // Fresh tries for the step that stopped. Jobs and notes stay, so nothing done is done twice.
    this.ctx.storage.sql.exec('DELETE FROM work WHERE run_id = ?', r.id);
    return this.act(r, { type: 'resumed', accountId: o.accountId });
  }
  async badRelease(o: { runId: string; accountId: string } | string, accountId?: string): Promise<Answered> {
    const runId = typeof o === 'string' ? o : o.runId, by = typeof o === 'string' ? accountId ?? '' : o.accountId;
    const r = await this.newestOnly(runId);
    if ('refused' in r) return r;
    if (r.judge?.badRelease) return this.act(r, { type: 'bad-asked', accountId: by });
    if (r.status !== 'done') return { refused: 'Bad release works after a run is live and healthy.' };
    const live = await this.kit(r).shop.live();
    if (live !== r.commit) return { refused: 'Bad release works after a run is live and healthy.' };
    return this.act(r, { type: 'bad-asked', accountId: by });
  }
  private async act(run: Run, e: Event): Promise<Answered> {
    let next: Run;
    try { next = apply(run, e, new Date().toISOString()); } catch (x) { if (x instanceof NotAllowed) return { refused: x.message }; throw x; }
    await this.save(next); await this.wake();
    return { run: this.show(next) };
  }

  override async alarm(): Promise<void> {
    const ready = await this.prepare();
    const run = await this.active();
    const work = run?.status === 'running' ? await this.tick(run).catch((e) => { console.error('The scheduler itself failed', (e as Error).message); return Date.now() + 30_000; }) : null;
    const after = run?.status === 'running' ? null : await this.reflect();
    const push = await this.sendPushes(), times = [ready, work, after, push].filter((t) => t !== null), next = times.length ? Math.min(...times) : null;
    // Something may have asked for an earlier wake-up while we worked.
    const set = await this.ctx.storage.getAlarm();
    if (next !== null && (set === null || set > next)) await this.wake(next);
  }
  /** Does at most one piece of work. Returns when to wake up again, or null to sleep until something happens. */
  private async tick(run: Run): Promise<number | null> {
    for (const j of this.rows(`SELECT * FROM jobs WHERE run_id = ? AND state = 'closed' AND used = 0 ORDER BY rowid`, run.id)) {
      const kind = j.kind as JobKind, wanted = Number(j.attempt) === run.attempt && todo(run).includes(kind);
      if (wanted) {
        const result = JSON.parse(j.result as string);
        const job: Job = { installationId: run.installationId, runId: run.id, attempt: Number(j.attempt), kind, expiresAt: Number(j.expires_at), nonce: j.nonce as string };
        const films = { before: this.filmFor(job, 'before'), after: this.filmFor(job, 'after') };
        const ok = await this.step(run, `take-${kind}`, kind, () => kind === 'build' ? takeBuild(run, this.kit(run), result) : takeProof(run, this.kit(run), result, (j.url as string | null) ?? '', films));
        if (ok !== 'done') return ok;
      }
      this.ctx.storage.sql.exec('UPDATE jobs SET used = 1 WHERE nonce = ?', j.nonce);
      return Date.now();
    }
    let soonest: number | null = null;
    for (const work of todo(run)) {
      const at = Number(this.one('SELECT next_at FROM work WHERE key = ?', this.key(run, work))?.next_at ?? 0);
      if (at > Date.now()) { soonest = Math.min(soonest ?? at, at); continue; }
      const next = await this.step(run, work, work, () => perform(work, run, this.kit(run)));
      return next === 'done' ? Date.now() : next;
    }
    return soonest;
  }
  /** Runs one step with a limited number of tries. 'done' means the run moved on. */
  private async step(run: Run, name: string, work: Work, go: () => Promise<Event | null>): Promise<'done' | number> {
    const key = this.key(run, name), tries = Number(this.one('SELECT tries FROM work WHERE key = ?', key)?.tries ?? 0) + 1;
    const stuck = async (reason: string) => { await this.finish(run.id, { type: 'blocked', reason }); return 'done' as const; };
    const async = name === 'build' || name === 'verify';
    if (tries > (async ? 2 : MAX_STEP_TRIES)) return stuck(async ? 'The workshop on GitHub did not answer twice. Nothing was shipped.' : `${DOING[work]} failed ${MAX_STEP_TRIES} times.`);
    // Written before the work, so a crash still counts as a try.
    const retryAt = Date.now() + this.retryMs * 3 ** (tries - 1);
    this.ctx.storage.sql.exec(`INSERT INTO work (key, run_id, what, tries, next_at, started_at) VALUES (?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET tries = excluded.tries, next_at = excluded.next_at`,
      key, run.id, work, tries, retryAt, new Date().toISOString());
    let e: Event | null;
    try { e = await go(); } catch (error) {
      if (error instanceof Stuck || error instanceof BudgetSpent) return stuck(error.message);
      console.error('A step failed', name, tries, (error as Error).name, (error as Error).message);
      return retryAt;
    }
    if (e === null) { const until = Date.now() + this.jobMs + this.retryMs; this.ctx.storage.sql.exec('UPDATE work SET next_at = ? WHERE key = ?', until, key); return until; }
    if (await this.finish(run.id, e)) return 'done';
    // A person stopped the run while it was going live. Put the old version back.
    if (e.type === 'live') { await this.kit(run).shop.undo(e.release.commit); console.warn('A release was undone because the run was stopped'); }
    return 'done';
  }
  /** Applies an event to the run as it is now, not as it was when the step began. */
  private async finish(id: string, e: Event): Promise<boolean> {
    try { await this.save(apply(this.load(id)!, e, new Date().toISOString())); return true; } catch (x) {
      if (!(x instanceof NotAllowed)) throw x;
      console.warn('A result was ignored', e.type, x.message); return false;
    }
  }

  // Used to build a kit.
  protected note(run: Run) {
    return {
      note: <K extends keyof Notes>(k: K): Notes[K] | undefined => { const r = this.one('SELECT value FROM notes WHERE run_id = ? AND key = ?', run.id, k); return r && JSON.parse(r.value as string); },
      setNote: <K extends keyof Notes>(k: K, v: Notes[K]): void => { this.ctx.storage.sql.exec('INSERT INTO notes VALUES (?,?,?) ON CONFLICT(run_id, key) DO UPDATE SET value = excluded.value', run.id, k, JSON.stringify(v)); },
    };
  }
  protected handoff(run: Run): Kit['handoff'] {
    return (h) => {
      const at = Date.now(), work = this.rows('SELECT started_at FROM work WHERE run_id = ? ORDER BY started_at DESC LIMIT 1', run.id)[0], u = h.uses;
      const body: Handoff = { id: crypto.randomUUID(), runId: run.id, department: h.department, role: h.role, startedAt: (work?.started_at as string | undefined) ?? new Date(at).toISOString(), endedAt: new Date(at).toISOString(),
        outcome: h.outcome, received: h.received, produced: h.produced, reason: h.reason, links: [],
        // A try holds the maker's call first and the checker's after it, so each role shows its own model.
        use: u.length ? { model: (h.role === 'maker' ? u[0] : u.at(-1))!.model, family: (h.role === 'maker' ? u[0] : u.at(-1))!.family, inputTokens: u.reduce((n, x) => n + x.inputTokens, 0), outputTokens: u.reduce((n, x) => n + x.outputTokens, 0), costUsd: u.reduce((n, x) => n + x.costUsd, 0) } : null };
      this.ctx.storage.sql.exec('INSERT INTO handoffs (id, run_id, at, body) VALUES (?,?,?,?)', body.id, run.id, at, JSON.stringify(body));
    };
  }
  protected async newJob(run: Run, kind: JobKind): Promise<Job> {
    const job: Job = { installationId: run.installationId, runId: run.id, attempt: run.attempt, kind, expiresAt: Date.now() + this.jobMs, nonce: crypto.randomUUID() };
    await this.openJob(job);
    return job;
  }
}
