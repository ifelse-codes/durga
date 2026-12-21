import test from 'node:test';
import assert from 'node:assert/strict';
import { openRequests, isJiraApi, plain, readTicket } from '../src/jira.ts';
const B = 'https://api.atlassian.com/ex/jira/11111111-1111-4111-8111-111111111111';
test("a person's token goes only to Atlassian's API", () => {
  assert.ok(isJiraApi(B) && isJiraApi(B.replace('api.atlassian.com', 'my-site.atlassian.net/gateway/api')));
  for (const u of [null, `${B}/x`, B.replace('https', 'http'), B.replace('.com', '.com.evil.example'), B.replace('api.atlassian.com', 'evil.example'), B.replace('api.', 'u@api.')]) assert.equal(isJiraApi(u), false, String(u));
});
test('the ticket is read as that person, and turned into plain text', async () => {
  let seen: any; const http = (async (url: string, init: any) => { seen = [url, init.headers.authorization]; return Response.json({ fields: { summary: 'Code refused', reporter: { accountId: 'c1' }, description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'My code' }, { type: 'hardBreak' }, { type: 'text', text: 'fails' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Thanks' }] }] } } }); }) as any;
  assert.deepEqual(await readTicket(B, 'U', 'DUR-1', 'https://s.atlassian.net', http), { issueKey: 'DUR-1', summary: 'Code refused', text: 'My code\nfails\nThanks', reporterAccountId: 'c1', url: 'https://s.atlassian.net/browse/DUR-1' });
  assert.deepEqual(seen, [`${B}/rest/api/3/issue/DUR-1?fields=summary,description,reporter`, 'Bearer U']); assert.equal(plain(null), '');
});
test('no access, no token and errors are plain refusals', async () => {
  for (const s of [403, 404]) assert.match(((await readTicket(B, 'U', 'DUR-1', null, (async () => new Response('secret', { status: s })) as any)) as any).refused, /cannot see DUR-1/);
  assert.match(((await readTicket(B, 'U', 'DUR-1', null, (async () => new Response('', { status: 500 })) as any)) as any).refused, /try again/);
  const never = (async () => { throw new Error('must not be called'); }) as any; assert.ok('refused' in (await readTicket(B, null, 'DUR-1', null, never))); assert.ok('refused' in (await readTicket('https://evil.example', 'U', 'DUR-1', null, never)));
});

test('open requests are read as the person, from Atlassian only, and odd keys are dropped', async () => {
  const B = 'https://api.atlassian.com/ex/jira/11111111-1111-4111-8111-111111111111', sent: any[] = [];
  const http = (async (u: string, i: any) => { sent.push([u, i]); return Response.json({ issues: [{ key: 'S-1', fields: { summary: 's', description: 'plain words', reporter: { accountId: 'c1' } } }, { key: '../x', fields: {} }] }); }) as any;
  const r = await openRequests(B, 'U', 'https://site.atlassian.net', http) as any[];
  assert.deepEqual(r.map((c) => [c.issueKey, c.text, c.url]), [['S-1', 'plain words', 'https://site.atlassian.net/browse/S-1']]);
  assert.equal(sent[0][1].headers.authorization, 'Bearer U'); assert.match(JSON.parse(sent[0][1].body).jql, /labels != durga/);
  const n = sent.length; assert.ok('refused' in (await openRequests('https://evil.example', 'U', null, http) as any)); assert.ok('refused' in (await openRequests(B, null, null, http) as any)); assert.equal(sent.length, n);
});
