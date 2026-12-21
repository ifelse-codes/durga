// The two doors out of a run: signed requests to our Forge app, and the live shop.
import { hmac, sha256Hex as sha256 } from './bytes.ts';
import { Stuck, type Atlassian, type Shop } from './steps.ts';

/** The web trigger of this very installation. Its address starts with the installation's own ID, so no other site can be named. */
export function isForgeUrl(u: unknown, installationId: string): u is string {
  // Signed tokens write the ID as ari:cloud:ecosystem::installation/<id>. The address holds only <id>.
  const id = /^(?:ari:cloud:ecosystem::installation\/)?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(installationId)?.[1], start = `https://${id}.webtrigger.atlassian.app/public/`;
  return id !== undefined && typeof u === 'string' && u.startsWith(start) && /^[\w-]{10,100}$/.test(u.slice(start.length));
}
export const forgeSecret = (master: string, installationId: string) => hmac(master, `forge-secret.v1.${installationId}`);

/** The Forge app does every Atlassian write. It checks the signature and the expiry, and does each `key` only once. */
export function forgeWrites(url: string | null, installationId: string, secret: string, http: typeof fetch = (...a) => fetch(...a), now = () => Date.now()): Atlassian {
  const send = async (kind: string, key: string, data: unknown): Promise<any> => {
    if (!isForgeUrl(url, installationId)) throw new Stuck('The Jira app has not connected yet. Open the Durga dashboard once, then start again.');
    const body = JSON.stringify({ kind, key, data, expiresAt: now() + 60_000 });
    const r = await http(url, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-durga-signature': await hmac(secret, `forge.v1.${body}`) } });
    if (!r.ok) { await r.body?.cancel(); throw new Error(`The Jira app refused "${kind}" (${r.status}).`); }
    return r.json();
  };
  return {
    createIssue: async (key, o) => { const r = await send('create-issue', key, o); if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(r?.issueKey)) throw new Error('The Jira app sent no issue key.'); return { issueKey: r.issueKey, url: String(r.url ?? '') }; },
    reply: async (key, o) => { await send('reply', key, o); },
    publish: async (key, o) => { await send('page', key, o); },
  };
}
/** The live shop. `site` is the shop host itself, so a check sees what a visitor sees. */
export function liveShop(store: any, site: { fetch(url: string): Promise<Response> }, slug: string): Shop {
  return {
    live: async () => (await store.state()).live, save: (c, f) => store.save(c, f), goLive: (c) => store.goLive(c), undo: async (c) => { await store.undo(c); },
    check: async (commit, digests) => {
      for (const [path, digest] of Object.entries(digests)) {
        const r = await site.fetch(`https://shop.internal/s/${slug}/${path}`), text = await r.text();
        if (r.status !== 200) return `The live shop cannot show ${path} (${r.status}).`;
        if (path === 'version.json' ? JSON.parse(text).commit !== commit : (await sha256(text)) !== digest) return `The live ${path} is not the approved version.`;
      }
      return null;
    },
  };
}
