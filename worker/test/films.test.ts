import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { MAX_FILM_BYTES, isFilmWhich, noFilms } from '../src/films.ts';
import { callbackKey, filmText, readFilmCallback, signCallback, signFilm } from '../src/jobs.ts';

const MASTER = 'm'.repeat(40);
const NOW = 1_800_000_000_000;
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const job = (o: Record<string, unknown> = {}) => ({ installationId: 'i1', runId: 'r1', attempt: 1, kind: 'verify', expiresAt: NOW + 60_000, nonce: 'job-1', ...o });

test('noFilms is a Films that stores nothing and the film limits are fixed', async () => {
  assert.equal(await noFilms.upload({ name: 'x.mp4', bytes: new ArrayBuffer(4), type: 'video/mp4' }), null);
  assert.equal(MAX_FILM_BYTES, 40 * 1024 * 1024);
  assert.deepEqual(['before', 'after', 'side', null, undefined].map(isFilmWhich), [true, true, false, false, false]);
});

test('a film signature covers job ID, side, length and body hash; wrong, expired and builder uploads are refused', async () => {
  const j = job(), body = new Uint8Array([1, 2, 3, 4]), digest = sha(body), key = await callbackKey(MASTER, j);
  const text = filmText(j.nonce, 'before', body.length, digest);
  assert.equal(text, `film.v1.job-1.before.4.${digest}`);
  const signature = await signFilm(key, j.nonce, 'before', body.length, digest);
  assert.equal(signature, await signCallback(key, text));
  assert.equal((await readFilmCallback(MASTER, JSON.stringify(j), 'before', body.length, digest, signature, NOW))?.nonce, j.nonce);

  // Wrong signature, swapped side, swapped body/hash, swapped length.
  assert.equal(await readFilmCallback(MASTER, JSON.stringify(j), 'before', body.length, digest, 'wrong', NOW), null);
  assert.equal(await readFilmCallback(MASTER, JSON.stringify(j), 'after', body.length, digest, signature, NOW), null);
  assert.equal(await readFilmCallback(MASTER, JSON.stringify(j), 'before', body.length, sha('other'), signature, NOW), null);
  assert.equal(await readFilmCallback(MASTER, JSON.stringify(j), 'before', body.length + 1, digest, signature, NOW), null);
  // Expired, wrong kind, tampered job and a builder key.
  const expired = job({ expiresAt: NOW });
  assert.equal(await readFilmCallback(MASTER, JSON.stringify(expired), 'before', body.length, digest, await signFilm(await callbackKey(MASTER, expired), expired.nonce, 'before', body.length, digest), NOW), null);
  const build = job({ kind: 'build' });
  assert.equal(await readFilmCallback(MASTER, JSON.stringify(build), 'before', body.length, digest, await signFilm(await callbackKey(MASTER, build), build.nonce, 'before', body.length, digest), NOW), null);
  const tampered = JSON.stringify(job({ runId: 'r2' }));
  assert.equal(await readFilmCallback(MASTER, tampered, 'before', body.length, digest, signature, NOW), null);
  assert.equal(await readFilmCallback(MASTER, 'not json', 'before', body.length, digest, signature, NOW), null);
  assert.equal(await readFilmCallback(MASTER, JSON.stringify(j), 'before', body.length, 'not-a-hash', signature, NOW), null);
});

const memKv = () => {
  const m = new Map<string, { value: ArrayBuffer; metadata: any; ttl?: number }>();
  return { m, kv: { put: async (k: string, value: ArrayBuffer, o: any) => { m.set(k, { value, metadata: o.metadata, ttl: o.expirationTtl }); },
    getWithMetadata: async (k: string) => m.get(k) ?? { value: null, metadata: null } } as unknown as KVNamespace };
};
test('a film kept in KV is served at its own random link, with a safe content type, and expires', async () => {
  const { kvFilms, serveFilm, FILM_DAYS } = await import('../src/films.ts');
  const { m, kv } = memKv();
  const up = await kvFilms(kv, 'https://d.example', () => 'a'.repeat(32)).upload({ name: 'x', bytes: new Uint8Array([1, 2, 3]).buffer, type: 'video/webm' });
  assert.equal(up!.url, `https://d.example/films/${'a'.repeat(32)}.webm`);
  assert.equal(m.get(`film:${'a'.repeat(32)}`)!.ttl, FILM_DAYS * 86_400);
  const r = await serveFilm(kv, `/films/${'a'.repeat(32)}.webm`);
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'video/webm'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]);
  for (const p of [`/films/${'a'.repeat(32)}.mp4`, `/films/${'b'.repeat(32)}.webm`, '/films/../x', `/films/${'a'.repeat(31)}.webm`, `/films/${'A'.repeat(32)}.webm`])
    assert.equal((await serveFilm(kv, p)).status, 404, p);
});
test('KV refuses films that are too big or not video, so they are reported missing', async () => {
  const { kvFilms, KV_MAX } = await import('../src/films.ts');
  const { m, kv } = memKv();
  const f = kvFilms(kv, 'https://d.example');
  assert.equal(await f.upload({ name: 'x', bytes: new ArrayBuffer(KV_MAX + 1), type: 'video/webm' }), null);
  assert.equal(await f.upload({ name: 'x', bytes: new ArrayBuffer(3), type: 'text/html' }), null);
  assert.equal(m.size, 0);
  const a = await f.upload({ name: 'x', bytes: new ArrayBuffer(3), type: 'video/mp4' }), b = await f.upload({ name: 'x', bytes: new ArrayBuffer(3), type: 'video/mp4' });
  assert.notEqual(a!.url, b!.url); assert.match(a!.url, /^https:\/\/d\.example\/films\/[0-9a-f]{32}\.mp4$/);
});
test('a film opened directly can play: its CSP allows media from itself and nothing else', async () => {
  const { kvFilms, serveFilm } = await import('../src/films.ts');
  const { kv } = memKv();
  await kvFilms(kv, 'https://d.example', () => 'c'.repeat(32)).upload({ name: 'x', bytes: new ArrayBuffer(3), type: 'video/mp4' });
  const csp = (await serveFilm(kv, `/films/${'c'.repeat(32)}.mp4`)).headers.get('content-security-policy')!;
  assert.match(csp, /default-src 'none'/); assert.match(csp, /media-src 'self'/); assert.doesNotMatch(csp, /script-src/);
});
