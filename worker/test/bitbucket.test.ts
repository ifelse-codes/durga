import test from 'node:test';
import assert from 'node:assert/strict';
import { Bitbucket } from '../src/bitbucket.ts';

const C = 'a'.repeat(40), BASE = 'https://api.bitbucket.org/2.0/repositories/w/r';
const page = (paths: string[], next?: string) => Response.json({ values: paths.map((path) => ({ type: 'commit_file', path })), ...(next ? { next } : {}) });

test('listing files never sends a page number, and follows Bitbucket\'s next link', async () => {
  const asked: string[] = [];
  const replies = [page(['shop/a.js'], `${BASE}/src/${C}/shop/?max_depth=6&pagelen=100&page=xyz`), page(['shop/b.js'])];
  const b = new Bitbucket({ workspace: 'w', slug: 'r', token: 't' }, (async (u: string) => { asked.push(u); return replies.shift()!; }) as any);
  assert.deepEqual(await b.list(C, 'shop'), ['shop/a.js', 'shop/b.js']);
  assert.ok(!/[?&]page=\d/.test(asked[0]), asked[0]); assert.equal(asked[1], `${BASE}/src/${C}/shop/?max_depth=6&pagelen=100&page=xyz`);
});
test('a next link anywhere else is refused before the token is sent', async () => {
  for (const next of ['https://evil.example/x', `${BASE}/src/${'b'.repeat(40)}/shop/?page=2`, `${BASE}/pullrequests`]) {
    const asked: string[] = [];
    const b = new Bitbucket({ workspace: 'w', slug: 'r', token: 't' }, (async (u: string) => { asked.push(u); return page(['shop/a.js'], next); }) as any);
    await assert.rejects(b.list(C, 'shop'), /Listing files failed/); assert.equal(asked.length, 1);
  }
});
test('Durga\'s commits carry Durga\'s own author name, not the token\'s', async () => {
  let form: FormData | null = null;
  const b = new Bitbucket({ workspace: 'w', slug: 'r', token: 't' }, (async (u: string, init?: RequestInit) => {
    if (u.endsWith('/src')) { form = init!.body as FormData; return new Response(null, { status: 201 }); }
    return Response.json({ target: { hash: C } });
  }) as any);
  await b.commit('durga/run-1', C, 'Run 1', [{ path: 'shop/a.js', content: 'x' }]);
  assert.match(String(form!.get('author')), /^Durga Engineer <[^@\s]+@noreply\.invalid>$/);
});
