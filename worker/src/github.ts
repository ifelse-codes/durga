// The workshop is GitHub Actions on a public repo, where anyone can read inputs and logs.
// So a job starts with only an ID. It proves who it is with GitHub's own sign-in token, then collects its key here.
import { jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { JobKind } from './jobs.ts';

export const GITHUB_ISSUER = 'https://token.actions.githubusercontent.com';
export const GITHUB_JWKS = `${GITHUB_ISSUER}/.well-known/jwks`;
export interface Workshop { repo: string; repoId: string; audience: string }
export const workshop = (env: { WORKSHOP_REPO: string; WORKSHOP_REPO_ID: string; PUBLIC_URL: string }): Workshop => ({ repo: env.WORKSHOP_REPO, repoId: env.WORKSHOP_REPO_ID, audience: env.PUBLIC_URL });
export interface WorkshopRun { kind: JobKind; runId: string; runAttempt: string; url: string }

/** Which job is calling? Null unless it is our workflow, on our main branch, on GitHub's own machines, started by us. */
export async function readWorkshopToken(authorization: string | null, shop: Workshop, keys: JWTVerifyGetKey): Promise<WorkshopRun | null> {
  const token = /^Bearer (\S+)$/.exec(authorization ?? '')?.[1];
  if (!token) return null;
  if (!/^[\w.-]+\/[\w.-]+$/.test(shop.repo) || !/^\d+$/.test(shop.repoId) || !shop.audience.startsWith('https://')) throw new Error('The workshop settings are not correct.');
  let c: Record<string, unknown>;
  try {
    c = (await jwtVerify(token, keys, { issuer: GITHUB_ISSUER, audience: shop.audience, algorithms: ['RS256'], requiredClaims: ['exp', 'iat'] })).payload;
  } catch (error) {
    console.warn('Workshop token refused', (error as { code?: string }).code ?? 'unknown');
    return null;
  }
  const kind = (['build', 'verify'] as const).find((k) => c.workflow_ref === `${shop.repo}/.github/workflows/${k}.yml@refs/heads/main`);
  const ours = kind && c.repository === shop.repo && c.repository_id === shop.repoId && c.ref === 'refs/heads/main' &&
    c.event_name === 'workflow_dispatch' && c.runner_environment === 'github-hosted';
  if (!ours || !/^\d+$/.test(String(c.run_id)) || !/^\d+$/.test(String(c.run_attempt))) return null;
  return { kind, runId: String(c.run_id), runAttempt: String(c.run_attempt), url: `https://github.com/${shop.repo}/actions/runs/${c.run_id}` };
}

/** Starts a job. The ID is the only thing sent, because everyone can see it. */
export async function startJob(shop: Workshop, token: string, kind: JobKind, jobId: string, http: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  const r = await http(`https://api.github.com/repos/${shop.repo}/actions/workflows/${kind}.yml/dispatches`, {
    method: 'POST', body: JSON.stringify({ ref: 'main', inputs: { job: jobId } }),
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'durga-front-door', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json' },
  });
  await r.body?.cancel();
  if (!r.ok) throw new Error(`Starting the ${kind} job failed (${r.status}).`);
}
