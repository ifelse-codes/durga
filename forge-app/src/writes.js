// Signed requests from the front door. Anything unsigned, changed, old or unknown is refused before it reaches Jira.
const { createHmac, timingSafeEqual, createHash } = require('node:crypto');

const reply = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify(body) });
const header = (request, name) => { const k = Object.keys(request.headers || {}).find((h) => h.toLowerCase() === name); const v = k && request.headers[k]; return String((Array.isArray(v) ? v[0] : v) || ''); };
const sign = (secret, body) => createHmac('sha256', secret).update(`forge.v1.${body}`).digest('base64url');
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const KEY = /^[A-Z][A-Z0-9_]{0,15}-\d{1,9}$/;
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

const KINDS = {
  'create-issue': {
    valid: (d) => text(d.title, 250) && d.spec && Array.isArray(d.spec.requirements) && Array.isArray(d.complaints) && d.complaints.every((c) => KEY.test(c.issueKey)),
    find: (a, d, mark) => a.findIssue(mark), run: (a, d, mark) => a.createIssue(d, mark),
  },
  reply: {
    valid: (d) => KEY.test(d.issueKey) && text(d.text, 2000),
    find: (a, d) => a.findReply(d.issueKey, d.text), run: (a, d) => a.reply(d.issueKey, d.text),
  },
  // Writing the same page twice is harmless, so there is nothing to look for after a lost answer.
  page: {
    valid: (d) => Array.isArray(d.entries) && d.entries.length <= 100 && Array.isArray(d.runs) && d.runs.length <= 50 && text(d.updatedAt, 40),
    find: async () => null, run: (a, d) => a.publishHandbook(d),
  },
};

async function handle(request, { secret, kvs, atlassian, now }) {
  const body = typeof request.body === 'string' ? request.body : '';
  const key = await secret();
  if (!key || !body || !same(header(request, 'x-durga-signature'), sign(key, body))) return reply(401, { error: 'not signed' });
  let m;
  try { m = JSON.parse(body); } catch { return reply(400, { error: 'not JSON' }); }
  if (!(m.expiresAt > now()) || m.expiresAt > now() + 10 * 60_000) return reply(401, { error: 'expired' });
  const kind = Object.prototype.hasOwnProperty.call(KINDS, m.kind) ? KINDS[m.kind] : null;
  if (!kind || !text(m.key, 200) || !m.data || !kind.valid(m.data)) return reply(400, { error: 'not understood' });

  const mark = `durga-${createHash('sha256').update(`${m.kind}:${m.key}`).digest('hex').slice(0, 24)}`, slot = `write:${mark}`;
  const before = await kvs.get(slot);
  if (before && before.result) return reply(200, before.result);
  // An earlier try started and never finished. It may have reached Jira, so look before doing it again.
  const found = before ? await kind.find(atlassian, m.data, mark) : null;
  if (!before) await kvs.set(slot, { startedAt: now() });
  const result = found || await kind.run(atlassian, m.data, mark);
  await kvs.set(slot, { result });
  return reply(200, result);
}
module.exports = { handle, sign };
