import { createRemoteJWKSet } from 'jose';
import { handleRpc } from './a2a.ts';
import { eyes, handleApi } from './api.ts';
import { FORGE_JWKS, readFit } from './fit.ts';
import { isFilmWhich, kvFilms, MAX_FILM_BYTES, noFilms, serveFilm } from './films.ts';
import { gateway } from './gateway.ts';
import { GITHUB_JWKS, readWorkshopToken, workshop } from './github.ts';
import { callbackKey, isJob, mintToken, readCallback, readFilmCallback } from './jobs.ts';
import { readTicket } from './jira.ts';
import { forgeSecret, isForgeUrl } from './outside.ts';
import type { JobDesk } from './desk.ts';
import type { Installation } from './kit.ts';
export { Installation } from './kit.ts';
export { JobDesk } from './desk.ts';

export interface Env {
  /** Finished films, served by unguessable link. */
  FILMS?: KVNamespace;
  INSTALLATIONS: DurableObjectNamespace<Installation>;
  DESK: DurableObjectNamespace<JobDesk>;
  /** The shop host is a separate Worker with its own address. */
  SHOPS: DurableObjectNamespace;
  SHOP_SITE: Fetcher;
  AI: Ai;
  /** Public address of the shop host. */
  SHOP_URL: string;
  BITBUCKET_WORKSPACE: string;
  BITBUCKET_REPO: string;
  /** Both set with `wrangler secret put`. Neither ever leaves this Worker. */
  BITBUCKET_TOKEN: string;
  GITHUB_TOKEN: string;
  /** The owner's OpenCode Go key, for the maker model. Optional: without it the maker uses its Workers AI backup. */
  OPENCODE_GO_KEY?: string;
  /** Public address of this Worker, with no slash at the end. */
  PUBLIC_URL: string;
  WORKSHOP_REPO: string;
  WORKSHOP_REPO_ID: string;
  APP_ID: string;
  /** Signs job tokens and callback keys. Set with `wrangler secret put`. */
  JOB_SECRET: string;
}

const forgeKeys = createRemoteJWKSet(new URL(FORGE_JWKS));
const githubKeys = createRemoteJWKSet(new URL(GITHUB_JWKS));
const no = (status: number) => new Response(null, { status });
const MAX_JSON = 1_000_000;

async function jsonBody(request: Request): Promise<any> {
  const raw = await request.text();
  if (raw.length > MAX_JSON) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}

/** Reads a film body without ever holding more than the limit. Null means it was too large. */
async function readFilmBody(request: Request, max: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.byteLength; }
  return all;
}

async function filmUpload(request: Request, env: Env): Promise<Response> {
  const which = new URL(request.url).searchParams.get('which');
  if (!isFilmWhich(which)) return no(400);
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase().split(';')[0].trim();
  if (!/^video\/[a-z0-9.+-]+$/.test(contentType)) return no(415);
  const declaredRaw = request.headers.get('content-length');
  if (declaredRaw !== null) {
    const declared = Number(declaredRaw);
    if (!/^\d+$/.test(declaredRaw) || !Number.isSafeInteger(declared)) return no(400);
    if (declared > MAX_FILM_BYTES) return no(413);
  }
  const rawJob = request.headers.get('x-durga-job') ?? '';
  let early: any;
  try { early = JSON.parse(rawJob); } catch { return no(401); }
  const now = Date.now();
  if (!isJob(early) || early.kind !== 'verify' || early.expiresAt <= now) return no(401);

  const body = await readFilmBody(request, MAX_FILM_BYTES);
  if (body === null) return no(413);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  const sha256 = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
  const job = await readFilmCallback(env.JOB_SECRET, rawJob, which, body.length, sha256, request.headers.get('x-durga-signature') ?? '', now);
  if (!job) return no(401);

  const store = env.INSTALLATIONS.getByName(job.installationId);
  const slot = await store.filmSlot(job, which);
  if (slot.state === 'closed') return no(409);
  if (slot.state === 'stored') return Response.json({ url: slot.url });

  const bytes = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer;
  const ext = contentType === 'video/webm' ? 'webm' : 'mp4';
  let uploaded: { url: string } | null;
  try {
    uploaded = await (env.FILMS ? kvFilms(env.FILMS, env.PUBLIC_URL) : noFilms).upload({ name: `durga-${job.nonce}.${which}.${ext}`, bytes, type: contentType });
  } catch (e) {
    console.error('A film could not be uploaded', (e as Error)?.name ?? 'unknown');
    return no(502);
  }
  const url = typeof uploaded?.url === 'string' && uploaded.url !== '' ? uploaded.url : null;
  const saved = await store.saveFilm(job, which, url);
  if (saved.state === 'closed') return no(409);
  return Response.json({ url: saved.url });
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/health') return Response.json({ ok: true });
    if (request.method === 'GET' && pathname.startsWith('/films/')) return env.FILMS ? serveFilm(env.FILMS, pathname) : no(404);
    if (pathname === '/jobs/film') {
      if (request.method !== 'POST') return no(405);
      return filmUpload(request, env);
    }
    if (request.method !== 'POST') return no(404);

    if (pathname === '/v1/chat/completions') return gateway(request, env);

    if (pathname === '/jobs/claim') {
      const run = await readWorkshopToken(request.headers.get('authorization'), workshop(env), githubKeys);
      if (!run) return no(401);
      const id = (await jsonBody(request))?.job;
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return no(400);
      const parcel = await env.DESK.getByName(id).take(run);
      if (!parcel) return no(404);
      const { job, spec } = parcel;
      await env.INSTALLATIONS.getByName(job.installationId).jobUrl(job, run.url);
      return Response.json({
        job, spec, key: await callbackKey(env.JOB_SECRET, job),
        token: job.kind === 'build' ? await mintToken(env.JOB_SECRET, job) : null,
      }, { headers: { 'cache-control': 'no-store' } });
    }

    if (pathname === '/jobs/result') {
      const raw = await request.text();
      if (raw.length > MAX_JSON) return no(413);
      const message = await readCallback(env.JOB_SECRET, raw, request.headers.get('x-durga-signature') ?? '', Date.now());
      if (!message) return no(401);
      const state = await env.INSTALLATIONS.getByName(message.job.installationId).closeJob(message.job, message.result);
      return Response.json({ state }, { status: state === 'unknown' ? 409 : 200 });
    }

    if (pathname.startsWith('/forge/')) {
      const caller = await readFit(request.headers.get('authorization'), env.APP_ID, forgeKeys);
      if (!caller) return no(401);
      const body = await jsonBody(request);
      if (body === undefined) return no(400);
      const store = env.INSTALLATIONS.getByName(caller.installationId);
      if (pathname === '/forge/a2a') {
        const app = request.headers.get('x-forge-oauth-system');
        if (app) await store.keepToken(app);
        return Response.json(await handleRpc(body, caller, {
          receive: async (m) => store.assign(m, caller.installationId, m.issueKey ? await readTicket(caller.jiraApiBase, request.headers.get('x-forge-oauth-user'), m.issueKey, caller.siteUrl) : null), find: (t, a) => store.find(t, a), cancel: (t, a) => store.cancel(t, a),
        }));
      }
      if (pathname === '/forge/api') return Response.json(await handleApi(body, caller, store as any, eyes(caller.jiraApiBase, request.headers.get('x-forge-oauth-user'), undefined, caller.siteUrl)), { headers: { 'cache-control': 'no-store' } });
      // The app tells us where to send writes. A person's own call can never do this.
      if (pathname === '/forge/connect') {
        if (caller.accountId !== null || !isForgeUrl(body?.url, caller.installationId)) {
          console.warn('Connection refused', JSON.stringify({ hasPerson: caller.accountId !== null, idShape: caller.installationId.replace(/[0-9a-f]/g, 'x') }));
          return no(403);
        }
        const { ready } = await store.connectForge(body.url);
        return Response.json({ ready, secret: await forgeSecret(env.JOB_SECRET, caller.installationId) }, { headers: { 'cache-control': 'no-store' } });
      }
    }
    return no(404);
  },
} satisfies ExportedHandler<Env>;
