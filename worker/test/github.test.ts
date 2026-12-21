import test from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { GITHUB_ISSUER, readWorkshopToken, startJob } from '../src/github.ts';

const shop = { repo: 'o/r', repoId: '42', audience: 'https://door.example' };
const pair = await generateKeyPair('RS256'), bad = await generateKeyPair('RS256');
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k', alg: 'RS256' }] });
const wf = (k: string, ref = 'refs/heads/main') => `o/r/.github/workflows/${k}.yml@${ref}`;
const good = { repository: 'o/r', repository_id: '42', ref: 'refs/heads/main', workflow_ref: wf('verify'), event_name: 'workflow_dispatch', runner_environment: 'github-hosted', run_id: '7', run_attempt: '1' };
const read = async (claims: object = {}, o: { aud?: string; iss?: string; exp?: string; key?: CryptoKey } = {}) => readWorkshopToken(`Bearer ${await new SignJWT({ ...good, ...claims })
  .setProtectedHeader({ alg: 'RS256', kid: 'k' }).setIssuedAt().setIssuer(o.iss ?? GITHUB_ISSUER).setAudience(o.aud ?? shop.audience).setExpirationTime(o.exp ?? '5m').sign(o.key ?? pair.privateKey)}`, shop, keys);

test('our workflows are recognised, each as its own kind', async () => {
  assert.deepEqual(await read(), { kind: 'verify', runId: '7', runAttempt: '1', url: 'https://github.com/o/r/actions/runs/7' });
  assert.equal((await read({ workflow_ref: wf('build') }))?.kind, 'build');
});
test('anything else is refused', async () => {
  for (const c of [{ repository: 'x/r' }, { repository_id: '43' }, { ref: 'refs/heads/x' }, { workflow_ref: wf('verify', 'refs/heads/x') }, { workflow_ref: wf('self-test') }, { workflow_ref: 'x/r/.github/workflows/verify.yml@refs/heads/main' },
    { event_name: 'pull_request' }, { event_name: 'push' }, { runner_environment: 'self-hosted' }, { run_id: undefined }, { run_attempt: 'x' }]) assert.equal(await read(c), null, JSON.stringify(c));
  for (const o of [{ aud: 'https://other.example' }, { iss: 'https://evil.example' }, { exp: '-1m' }, { key: bad.privateKey }]) assert.equal(await read({}, o), null);
  for (const h of [null, '', 'Bearer a.b.c']) assert.equal(await readWorkshopToken(h, shop, keys), null);
});
test('missing settings are an error, not a pass', async () => { await assert.rejects(readWorkshopToken('Bearer x', { ...shop, repoId: '' }, keys)); });
test('starting a job sends only its ID, and a failure never quotes the token', async () => {
  let sent: any;
  const http = (status: number) => (async (url: string, init: RequestInit) => { sent = { url, body: JSON.parse(String(init.body)) }; return new Response(null, { status }); }) as unknown as typeof fetch;
  await startJob(shop, 'SECRET', 'verify', 'id-1', http(204));
  assert.deepEqual(sent, { url: 'https://api.github.com/repos/o/r/actions/workflows/verify.yml/dispatches', body: { ref: 'main', inputs: { job: 'id-1' } } });
  await assert.rejects(startJob(shop, 'SECRET', 'verify', 'id-1', http(403)), (e: Error) => /403/.test(e.message) && !/SECRET/.test(String(e.stack)));
});
