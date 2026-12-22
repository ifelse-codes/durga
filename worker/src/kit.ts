// Connects one installation to the outside world: models, Bitbucket, GitHub, the shop host and the Forge app.
import type { Connection } from '../../contracts/api.ts';
import type { Run } from '../../contracts/types.ts';
import { Bitbucket } from './bitbucket.ts';
import { departments } from './departments/index.ts';
import { askModel } from './gateway.ts';
import { startJob, workshop } from './github.ts';
import { Runner } from './installation.ts';
import { forgeSecret, forgeWrites, liveShop } from './outside.ts';
import { newSlug, prepareShop } from './setup.ts';
import { Stuck, type Atlassian, type Kit } from './steps.ts';

export class Installation extends Runner {
  private code(): Bitbucket { return new Bitbucket({ workspace: this.env.BITBUCKET_WORKSPACE, slug: this.env.BITBUCKET_REPO, token: this.env.BITBUCKET_TOKEN }); }
  protected async setUp(): Promise<void> {
    const slug = this.setting('newSlug') ?? newSlug();
    this.setSetting('newSlug', slug); // kept, so a second try finishes the same shop
    await prepareShop(this.code(), liveShop(this.env.SHOPS.getByName(slug), this.env.SHOP_SITE, slug), slug);
    this.setSetting('slug', slug);
  }
  async overview() {
    const slug = this.setting('slug'), limits = this.limits();
    if (!slug) return { limits, shop: null };
    const s: { live: string | null } = await (this.env.SHOPS.getByName(slug) as any).state();
    return { limits, shop: { url: `${this.env.SHOP_URL}/s/${slug}/`, liveCommit: s.live, healthy: null, checkedAt: null } };
  }
  /** Only what Durga itself has seen work. Anything not used yet says so. */
  async connections(): Promise<Connection[]> {
    const { limits, shop } = await this.overview(), at = this.setting('connectedAt'), ready = this.setting('slug') !== null, runs = await this.listRuns();
    const c = (id: Connection['id'], name: string, state: Connection['state'], detail: string, checkedAt: string | null = null, url: string | null = null): Connection => ({ id, name, state, detail, checkedAt, ...(url ? { url } : {}) });
    return [
      c('frontdoor', 'Front door', 'ok', 'It answered this page.', new Date().toISOString()),
      c('jira', 'Jira', at ? 'ok' : 'problem', at ? 'The Durga app is connected.' : 'The Durga app has not connected yet. It tries again every hour.', at),
      c('bitbucket', 'Bitbucket', ready ? 'ok' : at ? 'problem' : 'unknown', ready ? "This site's own branch is ready." : 'The branch for this site is not ready yet.'),
      c('shop', 'Demo shop', shop?.liveCommit ? 'ok' : 'problem', shop?.liveCommit ? `Version ${shop.liveCommit.slice(0, 7)} is live.` : 'The shop is not live yet.', null, shop?.liveCommit ? shop.url : null),
      c('ai', 'AI models', limits.aiUsdToday >= limits.aiUsdPerDay ? 'problem' : runs.length ? 'ok' : 'unknown', limits.aiUsdToday >= limits.aiUsdPerDay ? "Today's AI budget is used up." : `${Math.round((limits.aiUsdToday / limits.aiUsdPerDay) * 100)}% of today's AI budget is used.`),
      c('confluence', 'Confluence', this.setting('handbookAt') ? 'ok' : 'unknown', this.setting('handbookAt') ? 'The handbook page is up to date.' : 'The handbook is written after the first finished run.', this.setting('handbookAt')),
      c('loom', 'Loom', 'unknown', 'Not used yet.'),
    ];
  }
  protected kit(run: Run): Kit {
    const { env } = this, slug = this.setting('slug');
    if (!slug) throw new Stuck('This site is not set up yet. Open Setup on the Durga dashboard.');
    const code = this.code();
    return {
      departments, repoUrl: `https://bitbucket.org/${env.BITBUCKET_WORKSPACE}/${env.BITBUCKET_REPO}`, mainBranch: `shop/${slug}`, code,
      ask: (q) => askModel(env, `durga-${q.role}`, q.system, q.user, q.maxTokens, { hold: (n, j, d) => this.hold(`run:${run.id}`, n, j, d), settle: (id, n) => this.settle(id, n) }),
      // Made when used, so a missing Forge address stops only the steps that write to Atlassian.
      atlassian: { createIssue: async (k, o) => (await this.forge(run)).createIssue(k, o), reply: async (k, o) => (await this.forge(run)).reply(k, o), publish: async (k, o) => (await this.forge(run)).publish(k, o) },
      shop: liveShop(env.SHOPS.getByName(slug), env.SHOP_SITE, slug),
      ...this.note(run), handoff: this.handoff(run), id: () => crypto.randomUUID(), now: () => Date.now(),
      startJob: async (kind, spec) => {
        const job = await this.newJob(run, kind);
        await env.DESK.getByName(job.nonce).leave({ job, spec });
        await startJob(workshop(env), env.GITHUB_TOKEN, kind, job.nonce);
      },
    };
  }
  private async forge(run: Run): Promise<Atlassian> { return forgeWrites(this.setting('forgeUrl'), run.installationId, await forgeSecret(this.env.JOB_SECRET, run.installationId)); }
}
