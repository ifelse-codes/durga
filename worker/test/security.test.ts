import test from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, generateKeyPair, exportJWK, createLocalJWKSet } from 'jose';
import { callbackKey, mintToken, readCallback, readToken, signCallback, type Job } from '../src/jobs.ts';
import { readFit } from '../src/fit.ts';

const M = 'm'.repeat(40), NOW = 1_800_000_000_000;
const job = (o: Partial<Job> = {}): Job => ({ installationId: 'i1', runId: 'r1', attempt: 1, kind: 'build', expiresAt: NOW + 1000, nonce: 'n1', ...o });

test('token round trip', async () => assert.deepEqual(await readToken(M, await mintToken(M, job()), NOW), job()));
test('token refused: expired, other secret, altered, junk', async () => {
  const t = await mintToken(M, job());
  assert.equal(await readToken(M, t, NOW + 1000), null);
  assert.equal(await readToken('x'.repeat(40), t, NOW), null);
  const other = (await mintToken(M, job({ runId: 'r2' }))).split('.')[0] + '.' + t.split('.')[1];
  assert.equal(await readToken(M, other, NOW), null);
  for (const j of ['', '.', 'a', 'a.b', 'a.b.c', `${t}.x`, '!.!']) assert.equal(await readToken(M, j, NOW), null);
});
test('a weak signing secret is an error, not a pass', async () => { await assert.rejects(mintToken('', job())); });

const signed = async (j: Job, result: unknown, keyJob = j) => {
  const raw = JSON.stringify({ job: j, result });
  return { raw, sig: await signCallback(await callbackKey(M, keyJob), raw) };
};
test('callback round trip', async () => {
  const { raw, sig } = await signed(job({ kind: 'verify' }), { ok: 1 });
  assert.deepEqual((await readCallback(M, raw, sig, NOW))?.result, { ok: 1 });
});
test('the builder key cannot sign a proof', async () => {
  const { raw, sig } = await signed(job({ kind: 'verify' }), { verdict: 'passed' }, job({ kind: 'build' }));
  assert.equal(await readCallback(M, raw, sig, NOW), null);
});
test('a key from another run, installation, attempt or nonce does not work', async () => {
  for (const o of [{ runId: 'r2' }, { installationId: 'i2' }, { attempt: 2 }, { nonce: 'n2' }]) {
    const { raw, sig } = await signed(job(), 1, job(o));
    assert.equal(await readCallback(M, raw, sig, NOW), null);
  }
});
test('callback refused: altered, expired, junk', async () => {
  const { raw, sig } = await signed(job(), { a: 1 });
  assert.equal(await readCallback(M, raw.replace('"a":1', '"a":2'), sig, NOW), null);
  assert.equal(await readCallback(M, raw, sig, NOW + 1000), null);
  assert.equal(await readCallback(M, 'nope', sig, NOW), null);
  assert.equal(await readCallback(M, raw, '', NOW), null);
});

const APP = 'ari:cloud:ecosystem::app/11111111-1111-4111-8111-111111111111';
const pair = await generateKeyPair('RS256'), bad = await generateKeyPair('RS256');
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k', alg: 'RS256' }] });
const fit = (o: { aud?: string; iss?: string; exp?: string; key?: CryptoKey; app?: object } = {}) =>
  new SignJWT({ app: { id: APP, installationId: 'inst', environment: { type: 'PRODUCTION' }, module: { key: 'm' }, ...o.app }, context: { cloudId: 'c' }, principal: 'user' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k' }).setIssuedAt().setAudience(o.aud ?? APP).setIssuer(o.iss ?? 'forge/invocation-token')
    .setExpirationTime(o.exp ?? '1m').sign(o.key ?? pair.privateKey);
test('Forge token accepted', async () => {
  const c = await readFit(`Bearer ${await fit()}`, APP, keys);
  assert.equal(c?.installationId, 'inst'); assert.equal(c?.accountId, 'user'); assert.equal(c?.cloudId, 'c');
});
test('Forge token refused', async () => {
  for (const o of [{ aud: APP.replace('1', '2') }, { iss: 'x' }, { exp: '-1m' }, { key: bad.privateKey }, { app: { id: 'other' } }, { app: { installationId: '' } }])
    assert.equal(await readFit(`Bearer ${await fit(o)}`, APP, keys), null);
  for (const h of [null, '', 'Bearer', 'Basic x', 'Bearer a.b.c']) assert.equal(await readFit(h, APP, keys), null);
});
