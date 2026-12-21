// The books of one installation: tasks people gave Durga, workshop jobs, and AI spending.
import { DurableObject } from 'cloudflare:workers';
import { FINAL, type Incoming, type Task, type TaskState } from './a2a.ts';
import type { Env } from './index.ts';
import type { Job } from './jobs.ts';

export type Row = Record<string, SqlStorageValue>;

export class Ledger extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, context_id TEXT NOT NULL, owner TEXT NOT NULL, issue_key TEXT, run_id TEXT,
        state TEXT NOT NULL, message TEXT NOT NULL, updated_at TEXT NOT NULL, push_url TEXT);
      CREATE TABLE IF NOT EXISTS messages (id TEXT NOT NULL, owner TEXT NOT NULL, task_id TEXT NOT NULL, PRIMARY KEY (id, owner));
      CREATE TABLE IF NOT EXISTS pushes (task_id TEXT PRIMARY KEY, tries INTEGER NOT NULL, next_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS tokens (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL, until INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (nonce TEXT PRIMARY KEY, run_id TEXT NOT NULL, attempt INTEGER NOT NULL, kind TEXT NOT NULL,
        expires_at INTEGER NOT NULL, state TEXT NOT NULL, result TEXT, url TEXT, used INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS job_films (nonce TEXT NOT NULL, which TEXT NOT NULL, url TEXT, PRIMARY KEY (nonce, which));
      CREATE TABLE IF NOT EXISTS spend (id TEXT PRIMARY KEY, nonce TEXT NOT NULL, day TEXT NOT NULL, micro_usd INTEGER NOT NULL, settled INTEGER NOT NULL);
    `);
  }

  protected one(sql: string, ...args: SqlStorageValue[]): Row | undefined {
    return this.ctx.storage.sql.exec<Row>(sql, ...args).toArray()[0];
  }
  private task(r: Row | undefined): Task | null {
    return r ? { id: r.id as string, contextId: r.context_id as string, ownerAccountId: r.owner as string, issueKey: r.issue_key as string | null,
      runId: r.run_id as string | null, state: r.state as TaskState, message: r.message as string, updatedAt: r.updated_at as string } : null;
  }

  async receive(m: Incoming): Promise<Task> {
    const seen = this.one('SELECT t.* FROM messages m JOIN tasks t ON t.id = m.task_id WHERE m.id = ? AND m.owner = ?', m.messageId, m.accountId);
    if (seen) return this.task(seen)!;
    const now = new Date().toISOString();
    // A known context belongs to one person. Anyone else gets a fresh one.
    const open = m.contextId ? this.task(this.one(
      `SELECT * FROM tasks WHERE context_id = ? AND owner = ? AND state IN ('TASK_STATE_WORKING','TASK_STATE_INPUT_REQUIRED') ORDER BY updated_at DESC LIMIT 1`,
      m.contextId, m.accountId)) : null;
    const owned = m.contextId ? this.one('SELECT issue_key FROM tasks WHERE context_id = ? AND owner = ? LIMIT 1', m.contextId, m.accountId) : undefined;
    const task: Task = open ?? {
      id: crypto.randomUUID(), contextId: owned ? m.contextId! : crypto.randomUUID(), ownerAccountId: m.accountId,
      issueKey: m.issueKey ?? (owned?.issue_key as string | null | undefined) ?? null, runId: null,
      state: 'TASK_STATE_WORKING', message: '', updatedAt: now,
    };
    task.message = `Durga has ${task.issueKey ?? 'your message'} and is getting started.`;
    task.state = 'TASK_STATE_WORKING';
    task.updatedAt = now;
    this.ctx.storage.sql.exec(
      `INSERT INTO tasks (id, context_id, owner, issue_key, run_id, state, message, updated_at, push_url) VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET state = excluded.state, message = excluded.message, updated_at = excluded.updated_at, push_url = COALESCE(excluded.push_url, push_url)`,
      task.id, task.contextId, task.ownerAccountId, task.issueKey, task.runId, task.state, task.message, task.updatedAt, m.pushUrl);
    this.ctx.storage.sql.exec('INSERT INTO messages (id, owner, task_id) VALUES (?, ?, ?)', m.messageId, m.accountId, task.id);
    return task;
  }
  async find(taskId: string, accountId: string): Promise<Task | null> {
    return this.task(this.one('SELECT * FROM tasks WHERE id = ? AND owner = ?', taskId, accountId));
  }
  async cancel(taskId: string, accountId: string): Promise<Task | 'final' | null> {
    const t = await this.find(taskId, accountId);
    if (!t) return null;
    if (FINAL.includes(t.state)) return 'final';
    return this.setTask(taskId, 'TASK_STATE_CANCELED', 'Stopped. Nothing was shipped.');
  }
  /** Final tasks never change again. */
  async setTask(taskId: string, state: TaskState, message: string): Promise<Task | null> {
    const t = this.task(this.one('SELECT * FROM tasks WHERE id = ?', taskId));
    if (!t || FINAL.includes(t.state)) return t;
    this.ctx.storage.sql.exec('UPDATE tasks SET state = ?, message = ?, updated_at = ? WHERE id = ?', state, message, new Date().toISOString(), taskId);
    await this.tellJira(taskId);
    return this.task(this.one('SELECT * FROM tasks WHERE id = ?', taskId));
  }

  /** Short-lived app token from the newest signed call. Used only to call Jira back, and never logged. */
  async keepToken(value: string): Promise<void> {
    this.ctx.storage.sql.exec('INSERT INTO tokens VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET value = excluded.value, until = excluded.until', value, Date.now() + 4 * 3_600_000);
  }
  /** Always later than now. With wake-ups set for this very millisecond, the local runtime sometimes kept one but never fired it, and the run stalled. */
  protected wake(at = 0): Promise<void> { return this.ctx.storage.setAlarm(Math.max(at, Date.now() + 1)); }
  /** Safety net: if a wake-up is long overdue, set it again. Called whenever somebody looks at the runs. */
  protected async nudge(): Promise<void> { const due = await this.ctx.storage.getAlarm(); if (due !== null && due < Date.now() - this.overdueMs) { console.warn('A wake-up was overdue and was set again'); await this.wake(); } }
  protected overdueMs = 10_000;
  protected http: (url: string, init: RequestInit) => Promise<Response> = (u, i) => fetch(u, i);
  /** Jira waits for a call when a task ends or needs a person. It is sent from the alarm, so a crash cannot lose it. */
  protected async tellJira(taskId: string): Promise<void> {
    const t = this.one('SELECT state, push_url FROM tasks WHERE id = ?', taskId);
    if (!t?.push_url || t.state === 'TASK_STATE_WORKING') return;
    this.ctx.storage.sql.exec('INSERT INTO pushes VALUES (?,0,?) ON CONFLICT(task_id) DO UPDATE SET tries = 0, next_at = excluded.next_at', taskId, Date.now());
    await this.wake();
  }
  /** Sends what is due. Returns when the next one is due, or null. */
  protected async sendPushes(): Promise<number | null> {
    const due = this.ctx.storage.sql.exec<Row>('SELECT p.tries, t.id, t.context_id, t.state, t.updated_at, t.push_url FROM pushes p JOIN tasks t ON t.id = p.task_id WHERE p.next_at <= ? LIMIT 5', Date.now()).toArray();
    for (const t of due) {
      const token = this.one('SELECT value FROM tokens WHERE until > ?', Date.now())?.value as string | undefined, id = t.id as string;
      // Removed first, so a change that happens while we send is queued again and not lost.
      this.ctx.storage.sql.exec('DELETE FROM pushes WHERE task_id = ?', id);
      if (!token) { console.warn('No token to call Jira back. Jira will find the result by asking.'); continue; }
      let status = 0, wait = 5;
      try {
        const r = await this.http(t.push_url as string, { method: 'POST', redirect: 'manual', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ statusUpdate: { taskId: id, contextId: t.context_id, status: { state: t.state, timestamp: t.updated_at } } }) });
        status = r.status; wait = Math.min(Math.max(Number(r.headers.get('retry-after')) || 5, 1), 300); await r.body?.cancel();
      } catch (error) { console.warn('Calling Jira back failed', (error as Error).name); }
      if ((status === 0 || status === 429 || status === 502 || status === 503) && Number(t.tries) < 5) {
        this.ctx.storage.sql.exec('INSERT INTO pushes VALUES (?,?,?) ON CONFLICT(task_id) DO NOTHING', id, Number(t.tries) + 1, Date.now() + wait * 1000);
      } else console.log('Jira call-back', t.state, status);
    }
    const next = this.one('SELECT MIN(next_at) AS n FROM pushes')?.n;
    return typeof next === 'number' ? next : null;
  }

  async openJob(job: Job): Promise<void> {
    this.ctx.storage.sql.exec('INSERT INTO jobs (nonce, run_id, attempt, kind, expires_at, state) VALUES (?,?,?,?,?,?)',
      job.nonce, job.runId, job.attempt, job.kind, job.expiresAt, 'open');
  }
  private openJobRow(job: Job): Row | undefined {
    return this.one(`SELECT * FROM jobs WHERE nonce = ? AND run_id = ? AND attempt = ? AND kind = ? AND expires_at = ? AND state = 'open' AND expires_at > ?`,
      job.nonce, job.runId, job.attempt, job.kind, job.expiresAt, Date.now());
  }
  /** Where to watch this job. Only shown to people. */
  async jobUrl(job: Job, url: string): Promise<void> {
    if (this.openJobRow(job)) this.ctx.storage.sql.exec('UPDATE jobs SET url = ? WHERE nonce = ?', url, job.nonce);
  }
  /** First result wins. A repeat changes nothing and says so. */
  async closeJob(job: Job, result: unknown): Promise<'accepted' | 'repeat' | 'unknown'> {
    if (this.openJobRow(job)) {
      this.ctx.storage.sql.exec(`UPDATE jobs SET state = 'closed', result = ? WHERE nonce = ?`, JSON.stringify(result ?? null), job.nonce);
      await this.wake();
      return 'accepted';
    }
    return this.one(`SELECT nonce FROM jobs WHERE nonce = ? AND state = 'closed'`, job.nonce) ? 'repeat' : 'unknown';
  }
  /** The film answer already stored for this open job and side, if any. */
  async filmSlot(job: Job, which: string): Promise<{ state: 'closed' } | { state: 'stored'; url: string | null } | { state: 'open' }> {
    if (!this.openJobRow(job)) return { state: 'closed' };
    const row = this.one('SELECT url FROM job_films WHERE nonce = ? AND which = ?', job.nonce, which);
    return row ? { state: 'stored', url: typeof row.url === 'string' ? row.url : null } : { state: 'open' };
  }
  /** First film answer wins. A repeat gets the first answer and changes nothing. */
  async saveFilm(job: Job, which: string, url: string | null): Promise<{ state: 'saved' | 'repeat' | 'closed'; url: string | null }> {
    if (!this.openJobRow(job)) return { state: 'closed', url: null };
    const row = this.one('SELECT url FROM job_films WHERE nonce = ? AND which = ?', job.nonce, which);
    if (row) return { state: 'repeat', url: typeof row.url === 'string' ? row.url : null };
    this.ctx.storage.sql.exec('INSERT INTO job_films (nonce, which, url) VALUES (?,?,?)', job.nonce, which, url);
    return { state: 'saved', url };
  }
  /** A film URL a finished or open job stored. Never comes from the result body. */
  filmFor(job: Job, which: string): string | null {
    const row = this.one('SELECT url FROM job_films WHERE nonce = ? AND which = ?', job.nonce, which);
    return typeof row?.url === 'string' ? row.url : null;
  }

  /** Holds the worst-case cost before the model is called, so parallel calls cannot pass the limit together. */
  async reserve(job: Job, microUsd: number, perJob: number, perDay: number): Promise<{ id: string } | { refused: string }> {
    return this.openJobRow(job) ? this.hold(job.nonce, microUsd, perJob, perDay) : { refused: 'This job is closed.' };
  }
  protected hold(holder: string, microUsd: number, perJob: number, perDay: number): { id: string } | { refused: string } {
    const day = new Date().toISOString().slice(0, 10);
    const used = Number(this.one('SELECT COALESCE(SUM(micro_usd),0) AS n FROM spend WHERE nonce = ?', holder)!.n);
    const today = Number(this.one('SELECT COALESCE(SUM(micro_usd),0) AS n FROM spend WHERE day = ?', day)!.n);
    if (used + microUsd > perJob) return { refused: 'This run has used its AI budget.' };
    if (today + microUsd > perDay) return { refused: "Today's AI budget is used up." };
    const id = crypto.randomUUID();
    this.ctx.storage.sql.exec('INSERT INTO spend (id, nonce, day, micro_usd, settled) VALUES (?,?,?,?,0)', id, holder, day, microUsd);
    return { id };
  }
  async settle(id: string, microUsd: number): Promise<void> {
    this.ctx.storage.sql.exec('UPDATE spend SET micro_usd = ?, settled = 1 WHERE id = ? AND settled = 0', microUsd, id);
  }
}
