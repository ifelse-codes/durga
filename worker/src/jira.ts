// Reads one ticket as the person who assigned it, so Durga never sees more than that person may see.
import type { Complaint } from '../../contracts/types.ts';

/** Plain text from Jira's document format. */
export function plain(node: any): string {
  if (typeof node === 'string') return node;
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return typeof node.text === 'string' ? node.text : '';
  if (node.type === 'hardBreak') return '\n';
  const inner = Array.isArray(node.content) ? node.content.map(plain).join('') : '';
  return /^(paragraph|heading|listItem|codeBlock|blockquote)$/.test(node.type) ? `${inner}\n` : inner;
}
/** Only Atlassian's own API addresses may receive a person's token. */
export const isJiraApi = (u: unknown): u is string => typeof u === 'string' &&
  /^https:\/\/(?:api\.atlassian\.com|[a-z0-9-]+\.atlassian\.net\/gateway\/api)\/ex\/jira\/[0-9a-f-]{36}$/.test(u);

/** The person's newest open customer requests, read as that person. Durga's own work items are left out. */
export async function openRequests(base: string | null, userToken: string | null, siteUrl: string | null, http: typeof fetch = (...a) => fetch(...a)): Promise<Complaint[] | { refused: string }> {
  if (!isJiraApi(base) || !userToken) return { refused: 'Jira did not say whose access to use, so Durga did not read any requests.' };
  const r = await http(`${base}/rest/api/3/search/jql`, { method: 'POST', redirect: 'manual', headers: { authorization: `Bearer ${userToken}`, accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ jql: 'projectType = "service_desk" AND statusCategory != Done AND (labels IS EMPTY OR labels != durga) ORDER BY created DESC', fields: ['summary', 'description', 'reporter'], maxResults: 12 }) });
  if (!r.ok) { await r.body?.cancel(); console.warn('Reading open requests failed', r.status); return { refused: `Jira did not answer (${r.status}). Please try again.` }; }
  const issues: any[] = ((await r.json()) as any)?.issues ?? [];
  return issues.filter((i) => /^[A-Z][A-Z0-9_]{0,15}-\d{1,9}$/.test(i?.key)).map((i) => ({ issueKey: i.key, summary: String(i.fields?.summary ?? '').slice(0, 300), text: plain(i.fields?.description).trim().slice(0, 6000),
    reporterAccountId: String(i.fields?.reporter?.accountId ?? ''), url: siteUrl ? `${siteUrl}/browse/${i.key}` : '' }));
}
export async function readTicket(base: string | null, userToken: string | null, key: string, siteUrl: string | null, http: typeof fetch = (...a) => fetch(...a)): Promise<Complaint | { refused: string }> {
  if (!isJiraApi(base) || !userToken) return { refused: 'Jira did not say whose access to use, so Durga did not read the ticket.' };
  const r = await http(`${base}/rest/api/3/issue/${encodeURIComponent(key)}?fields=summary,description,reporter`, { headers: { authorization: `Bearer ${userToken}`, accept: 'application/json' } });
  if (!r.ok) { await r.body?.cancel(); console.warn('Reading the ticket failed', r.status); return { refused: r.status === 404 || r.status === 403 ? `You cannot see ${key}, so Durga cannot either.` : `Jira did not answer (${r.status}). Please try again.` }; }
  const f = ((await r.json()) as any)?.fields ?? {};
  return { issueKey: key, summary: String(f.summary ?? '').slice(0, 300), text: plain(f.description).trim().slice(0, 6000), reporterAccountId: String(f.reporter?.accountId ?? ''), url: siteUrl ? `${siteUrl}/browse/${key}` : '' };
}
