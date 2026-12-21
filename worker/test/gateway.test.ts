import test from 'node:test';
import assert from 'node:assert/strict';
import { cost, gateway, MODELS } from '../src/gateway.ts';
import { mintToken } from '../src/jobs.ts';

const S = 's'.repeat(40), job = { installationId: 'i', runId: 'r', attempt: 1, kind: 'build' as const, expiresAt: Date.now() + 60_000, nonce: 'n' };
const token = await mintToken(S, job), maker = MODELS['durga-maker'].backup!; // no Go key in these tests, so the backup answers
function setup(reply: () => Response | Promise<Response> = () => Response.json({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } })) {
  const log: any = { held: [], settled: [], sent: [] };
  const env: any = { JOB_SECRET: S, AI: { run: async (id: string, input: any) => (log.sent.push([id, input]), reply()) },
    INSTALLATIONS: { getByName: () => ({ reserve: async (_: any, n: number, perJob: number) => (log.held.push(n), n > perJob ? { refused: 'This run has used its AI budget.' } : { id: 'h' }), settle: async (_: string, n: number) => { log.settled.push(n); } }) } };
  const ask = (body: object | string, auth = token) => gateway(new Request('https://x/v1/chat/completions', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { authorization: `Bearer ${auth}` } }), env);
  return { log, ask };
}
const say = (content: unknown, o = {}) => ({ model: 'durga-maker', messages: [{ role: 'user', content }], ...o });

test('the hold covers the worst case, then the real cost is recorded', async () => {
  const { log, ask } = setup(); const r = await ask(say('hi'));
  assert.equal(r.status, 200); assert.equal(((await r.json()) as any).model, 'durga-maker');
  assert.deepEqual(log.settled, [cost(maker, 10, 5)]); assert.ok(log.held[0] > log.settled[0]);
});
test('emoji are held by bytes, not characters', async () => {
  const { log, ask } = setup(); await ask(say('😀'.repeat(50_000), { max_tokens: 1 }));
  assert.ok(log.held[0] >= cost(maker, 200_000, 1), String(log.held[0]));
});
test('a huge emoji message is refused before any model is called', async () => {
  const { log, ask } = setup(); assert.equal((await ask(say('😀'.repeat(200_000)))).status, 413); assert.equal(log.sent.length, 0);
});
test('images are refused, plain text parts are not', async () => {
  const { log, ask } = setup();
  for (const c of [[{ type: 'image_url', image_url: { url: 'https://x/y.png' } }], [{ type: 'text', text: 'a' }, { type: 'input_audio' }], 5, {}]) assert.equal((await ask(say(c))).status, 400);
  assert.equal(log.sent.length, 0); assert.equal((await ask(say([{ type: 'text', text: 'a' }]))).status, 200);
});
test('output is capped, and only known settings are passed on', async () => {
  const { log, ask } = setup(); await ask(say('a', { max_tokens: 1e9, n: 50, user: 'x' }));
  const [id, input] = log.sent[0]; assert.equal(id, maker.id); assert.equal(input.max_tokens, 8000); assert.deepEqual(Object.keys(input).sort(), ['max_tokens', 'messages', 'reasoning_effort', 'stream']); assert.equal(input.reasoning_effort, 'low');
});
test('unknown models and inherited names are refused', async () => {
  const { ask } = setup(); for (const m of ['gpt-x', 'constructor', '__proto__', null]) assert.equal((await ask({ model: m, messages: [] })).status, 400);
  assert.equal((await ask('nope')).status, 400); assert.equal((await ask(say('a'), 'a.b')).status, 401);
});
test('no usage figure keeps the full hold; a failed call costs nothing', async () => {
  const a = setup(() => Response.json({ choices: [] })); await a.ask(say('a')); assert.deepEqual(a.log.settled, []);
  const b = setup(() => new Response('secret detail', { status: 500 })); const r = await b.ask(say('a')); assert.equal(r.status, 502); assert.ok(!(await r.text()).includes('secret')); assert.deepEqual(b.log.settled, [0]);
  const c = setup(() => { throw new Error('down'); }); assert.equal((await c.ask(say('a'))).status, 502); assert.deepEqual(c.log.settled, [0]);
});
test('a stream is billed from its last usage line, even when split across chunks', async () => {
  const parts = ['data: {"choices":[]}\n\ndata: {"choices":[],"us', 'age":{"prompt_tokens":100,"completion_tokens":20}}\n\ndata: [DONE]\n\n'];
  const s = setup(() => new Response(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } })));
  assert.equal(await (await s.ask(say('a', { stream: true }))).text(), parts.join('')); assert.deepEqual(s.log.settled, [cost(maker, 100, 20)]);
});
test('a spent free allowance is said plainly, and families differ', async () => {
  const a = setup(() => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); }), r = await a.ask(say('a')); assert.equal(r.status, 429); assert.match(await r.text(), /midnight UTC/); assert.deepEqual(a.log.settled, [0]);
  assert.equal((await setup(() => new Response('busy', { status: 429 })).ask(say('a'))).status, 503, 'a busy model is worth another try');
  assert.equal(new Set(Object.values(MODELS).map((m) => m.family)).size, 3);
});

test('an empty model answer comes back as empty text, billed, so the retries can deal with it', async () => {
  const { askModel } = await import('../src/gateway.ts');
  const settled: number[] = [];
  const env: any = { AI: { run: async () => Response.json({ choices: [{ message: { content: null }, finish_reason: 'length' }], usage: { prompt_tokens: 10, completion_tokens: 20 } }) } };
  const r = await askModel(env, 'durga-checker', 's', 'u', 100, { hold: () => ({ id: 'h' }), settle: async (_id, n) => { settled.push(n); } });
  assert.equal(r.text, ''); assert.equal(r.use.outputTokens, 20); assert.equal(settled.length, 1);
});

test('the maker asks the Go plan first, with the key only in the header, and bills the Go model', async () => {
  const { askModel } = await import('../src/gateway.ts');
  const seen: any[] = [], logs: string[] = [], real = globalThis.fetch, warn = console.warn;
  globalThis.fetch = (async (url: string, init: any) => { seen.push([url, init]); return Response.json({ choices: [{ message: { content: 'hi' } }], usage: { prompt_tokens: 3, completion_tokens: 4 } }); }) as any;
  console.warn = (...a: any[]) => { logs.push(a.join(' ')); };
  try {
    const settled: number[] = [], env: any = { OPENCODE_GO_KEY: 'go-secret', AI: { run: async () => { throw new Error('Workers AI should not be asked'); } } };
    const r = await askModel(env, 'durga-maker', 's', 'u', 100, { hold: () => ({ id: 'h' }), settle: async (_id, n) => { settled.push(n); } });
    assert.equal(r.text, 'hi'); assert.equal(r.use.family, 'deepseek'); assert.equal(r.use.model, 'deepseek-v4.1-flash');
    assert.match(seen[0][0], /^https:\/\/opencode\.ai\/inference\/go\/openai\/v1\/chat\/completions$/); assert.equal(seen[0][1].headers['user-agent'], 'durga/1.0'); assert.ok(seen[0][1].headers['x-opencode-session']);
    assert.equal(seen[0][1].headers.authorization, 'Bearer go-secret'); assert.ok(!seen[0][1].body.includes('go-secret'));
    assert.equal(JSON.parse(seen[0][1].body).model, 'deepseek-v4.1-flash'); assert.deepEqual(settled, [cost(MODELS['durga-maker'], 3, 4)]);
  } finally { globalThis.fetch = real; console.warn = warn; }
  assert.ok(!logs.join(' ').includes('go-secret'));
});

test('a 404 tries the older Go address; a Go failure falls back to the small Workers AI model', async () => {
  const { askModel } = await import('../src/gateway.ts');
  const real = globalThis.fetch, warn = console.warn; console.warn = () => {};
  const urls: string[] = [], ran: string[] = [];
  try {
    globalThis.fetch = (async (url: string) => { urls.push(url); return urls.length === 1 ? new Response('no', { status: 404 }) : new Response('limit reached', { status: 429 }); }) as any;
    const env: any = { OPENCODE_GO_KEY: 'k', AI: { run: async (id: string) => (ran.push(id), Response.json({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })) } };
    const r = await askModel(env, 'durga-maker', 's', 'u', 100, { hold: () => ({ id: 'h' }), settle: async () => {} });
    assert.equal(urls.length, 2); assert.match(urls[1], /zen\/go\/v1/); assert.deepEqual(ran, ['@cf/openai/gpt-oss-20b']);
    assert.equal(r.text, 'ok'); assert.equal(r.use.family, 'gpt-oss');
    globalThis.fetch = (async () => { throw new Error('network down'); }) as any;
    const r2 = await askModel(env, 'durga-maker', 's', 'u', 100, { hold: () => ({ id: 'h' }), settle: async () => {} });
    assert.equal(r2.use.family, 'gpt-oss');
  } finally { globalThis.fetch = real; console.warn = warn; }
});

test('only light models: no 120b model, and maker, checker and retry are three families', () => {
  const all = Object.values(MODELS).flatMap((m) => [m, ...(m.backup ? [m.backup] : [])]);
  assert.ok(all.every((m) => !/120b|-pro\b|max\b/.test(m.id)), all.map((m) => m.id).join(', '));
  assert.equal(MODELS['durga-maker'].id, 'deepseek-v4.1-flash');
  const fams = (n: string) => [MODELS[n].family, MODELS[n].backup?.family].filter(Boolean);
  for (const a of ['durga-maker', 'durga-checker', 'durga-retry']) for (const b of ['durga-maker', 'durga-checker', 'durga-retry']) if (a !== b) for (const f of fams(a)) assert.ok(!fams(b).includes(f), `${a} and ${b} share ${f}`);
});

test('the checker uses the free Go model, and Workers AI only when Go fails', async () => {
  const { askModel } = await import('../src/gateway.ts');
  const real = globalThis.fetch, warn = console.warn; console.warn = () => {};
  const bodies: any[] = [], ran: string[] = [];
  const env: any = { OPENCODE_GO_KEY: 'k', AI: { run: async (id: string) => (ran.push(id), Response.json({ choices: [{ message: { content: 'cf' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })) } };
  try {
    globalThis.fetch = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return Response.json({ choices: [{ message: { content: 'go' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }); }) as any;
    const a = await askModel(env, 'durga-checker', 's', 'u', 50, { hold: () => ({ id: 'h' }), settle: async () => {} });
    assert.equal(a.use.family, 'subq'); assert.equal(bodies[0].model, 'subq-savant-1.4-free'); assert.deepEqual(ran, []);
    globalThis.fetch = (async () => new Response('busy', { status: 503 })) as any;
    const b = await askModel(env, 'durga-checker', 's', 'u', 50, { hold: () => ({ id: 'h' }), settle: async () => {} });
    assert.equal(b.use.family, 'glm'); assert.deepEqual(ran, ['@cf/zai-org/glm-4.7-flash']);
  } finally { globalThis.fetch = real; console.warn = warn; }
});

test('the retry uses the free Go model first, and Workers AI only when Go fails', async () => {
  const { askModel } = await import('../src/gateway.ts');
  const real = globalThis.fetch, warn = console.warn; console.warn = () => {};
  const ran: string[] = [];
  const env: any = { OPENCODE_GO_KEY: 'k', AI: { run: async (id: string) => (ran.push(id), Response.json({ choices: [{ message: { content: 'cf' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })) } };
  try {
    globalThis.fetch = (async (_u: string, init: any) => Response.json({ model: JSON.parse(init.body).model, choices: [{ message: { content: 'go' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })) as any;
    const a = await askModel(env, 'durga-retry', 's', 'u', 50, { hold: () => ({ id: 'h' }), settle: async () => {} });
    assert.equal(a.use.family, 'iceman'); assert.deepEqual(ran, []);
    globalThis.fetch = (async () => new Response('limit', { status: 429 })) as any;
    const b = await askModel(env, 'durga-retry', 's', 'u', 50, { hold: () => ({ id: 'h' }), settle: async () => {} });
    assert.equal(b.use.family, 'gemma'); assert.deepEqual(ran, ['@cf/google/gemma-4-26b-a4b-it']);
  } finally { globalThis.fetch = real; console.warn = warn; }
});

test('every department asks Go first; Workers AI is only ever a backup', () => {
  for (const [name, m] of Object.entries(MODELS)) { assert.equal(m.via, 'go', name); assert.equal(m.backup?.via, 'cf', name); }
});
