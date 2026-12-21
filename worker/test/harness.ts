// Test-only Worker: lets the runtime tests call the Durable Objects directly. Never deployed.
import worker, { type Env } from '../src/index.ts';
import { Runner } from '../src/installation.ts';
import type { Job } from '../src/jobs.ts';
import type { Kit } from '../src/steps.ts';
import type { Run } from '../../contracts/types.ts';
export { JobDesk } from '../src/index.ts';

const P = 'shop/js/a.js', START = { 'shop/index.html': '<p data-testid="note">', [P]: 'old' };
const use = { model: 'm', family: 'glm', inputTokens: 10, outputTokens: 5, costUsd: 0.01 }, yes = <T>(value: T) => ({ value, tries: [{ made: '', reason: null, refusedBy: null, uses: [{ ...use, family: 'deepseek' }, use] }] }); // maker's call first, then the checker's
/** The real scheduler, storage, steps, engine and gate, with the outside world kept in memory. */
export class Installation extends Runner {
  protected override retryMs = 2;
  private commits: Record<string, string>[] = [START]; private branches: Record<string, number> = { main: 0 }; private hash = (i: number) => i.toString(16).padStart(40, '0');
  private world = { live: 'e'.repeat(40) as string | null, previous: null as string | null, log: [] as string[], jobs: [] as Job[], fail: {} as Record<string, number>, slowLive: 0, page: null as any, holdReview: false, reviewRelease: null as (() => void) | null };
  private calls: { url: string; auth: string; body: any }[] = []; private replies: number[] = [];
  protected override http = async (url: string, init: RequestInit) => { this.calls.push({ url, auth: (init.headers as any).authorization, body: JSON.parse(String(init.body)) }); return new Response(null, { status: this.replies.shift() ?? 202, headers: { 'retry-after': '1' } }); };
  async pushed(replies?: number[]) { if (replies) this.replies = replies; return this.calls; }
  async peek() { return this.world; }
  async set(o: { fail?: Record<string, number>; slowLive?: number; jobMs?: number; retryMs?: number; holdReview?: boolean }) { const { jobMs, retryMs, ...rest } = o; Object.assign(this.world, rest); if (jobMs) this.jobMs = jobMs; if (retryMs) this.retryMs = retryMs; }
  async releaseReview() { this.world.holdReview = false; const done = this.world.reviewRelease; this.world.reviewRelease = null; done?.(); }
  protected kit(run: Run): Kit {
    const w = this.world, at = (h: string) => this.commits[parseInt(h, 16)];
    const hit = (what: string) => { w.log.push(what); if ((w.fail[what] ?? 0) > 0) { w.fail[what]--; throw new Error(`${what} is down`); } };
    const head = async (b: string) => { if (!(b in this.branches)) throw Object.assign(new Error('missing'), { status: 404 }); return this.hash(this.branches[b]); };
    return {
      ...this.note(run), handoff: this.handoff(run), id: () => crypto.randomUUID(), now: () => Date.now(), repoUrl: 'r', mainBranch: 'main', ask: async () => { throw new Error('unused'); },
      startJob: async (kind) => { hit(kind); w.jobs.push(await this.newJob(run, kind)); },
      code: { head, createBranch: async (b, c) => { this.branches[b] = parseInt(c, 16); }, list: async (c, folder) => Object.keys(at(c)).filter((p) => p.startsWith(`${folder}/`)), readFile: async (c, p) => at(c)[p] ?? null,
        commit: async (b, _p, _m, ch) => { this.commits.push({ ...this.commits[this.branches[b]], ...Object.fromEntries(ch.map((c) => [c.path, c.content!])) }); this.branches[b] = this.commits.length - 1; return head(b); },
        openPullRequest: async () => ({ id: 1, url: 'https://pr' }), merge: async () => { hit('merge'); return 'f'.repeat(40); }, setStatus: async () => {} },
      atlassian: { createIssue: async () => { hit('issue'); return { issueKey: 'D-1', url: '' }; }, reply: async () => hit('reply'), publish: async (_k, o) => { hit('page'); w.page = o; } },
      shop: { live: async () => w.live, save: async () => {}, check: async (commit: string) => w.live === commit ? null : 'The live shop is not the approved version.',
        undo: async (c: string) => { if (w.live !== c) throw new Error('not live'); w.live = w.previous; w.previous = null; w.log.push('undo'); },
        goLive: async (c) => { hit('live'); const previous = w.live; w.live = c; w.previous = previous; if (w.slowLive) await new Promise((r) => setTimeout(r, w.slowLive)); return { previous }; } },
      departments: {
        support: async () => { hit('support'); return yes([{ id: 'p1', title: 'Codes refused', summary: 's', quotes: [{ issueKey: 'S-1', text: 'my code' }] }]); },
        product: async () => yes({ title: 'T', summary: 's', requirements: [{ id: 'R1', when: 'w', then: 't' }], notDoing: [] }), design: async () => yes({ approach: 'a', why: 'w', rejected: [], allowedFiles: [P] }),
        tests: async () => yes({ title: 't', change: 'c', steps: [], checks: [{ id: 'c1', selector: 's', kind: 'visible', equals: true }], requirements: [{ id: 'R1', text: 't', checks: ['c1'] }], regressionCheck: 'c1' }),
        review: async (i) => { if (w.holdReview) await new Promise<void>((ok) => { w.reviewRelease = ok; }); return yes({ verdict: 'ACCEPT', defects: [], requirements: [{ id: 'R1', state: 'SHIPPED' }], inputsSha: i.inputsSha }); },
        reply: async () => yes({ text: 'Fixed' }),
        helpPage: async () => { throw new Error('unused'); }, lesson: async (i) => { hit('lesson'); return yes({ title: 'Check codes in both cases', body: i.whatHappened.join(' ') }); },
      },
    };
  }
}
export default {
  async fetch(request: Request, env: Env) {
    if (new URL(request.url).pathname !== '/__do') return worker.fetch(request as any, env);
    const { installation, desk, calls } = (await request.json()) as { installation: string; desk?: string; calls: [string, ...unknown[]][] };
    const stub: any = desk ? env.DESK.getByName(desk) : env.INSTALLATIONS.getByName(installation);
    return Response.json(await Promise.all(calls.map(([name, ...args]) => stub[name](...args))));
  },
};
