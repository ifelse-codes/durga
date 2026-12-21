// The only door to AI models. Agents bring a short-lived job token; they never see a real key.
import type { ModelUse } from '../../contracts/types.ts';
import type { Env } from './index.ts';
import { readToken, type Job } from './jobs.ts';

/** Where a model runs: `go` is the owner's OpenCode Go plan (key only on this Worker), `cf` is Workers AI. */
export interface Model { id: string; family: string; input: number; output: number; via: 'go' | 'cf'; extra?: object; backup?: Model }
/**
 * Price in micro-dollars per token (the same number as dollars per million tokens). Workers AI prices from Dec 2026.
 * The Go plan has no per-call price, so its numbers are a high estimate used only to keep the per-installation limits.
 * Light models only (owner's rule, 21 Dec 2026). Three families, so no model checks its own work, and a retry uses a new family.
 * Every department runs on Go first (no Workers Paid, owner's rule 21 Dec). Workers AI is only the last backup, so a spent free
 * allowance does not stop a run, and the app keeps working if Go is ever unavailable.
 */
export const MODELS: Record<string, Model> = {
  'durga-maker': { id: 'deepseek-v4.1-flash', family: 'deepseek', input: 0.5, output: 1.5, via: 'go',
    backup: { id: '@cf/openai/gpt-oss-20b', family: 'gpt-oss', input: 0.2, output: 0.3, via: 'cf', extra: { reasoning_effort: 'low' } } },
  // Free on Go for a limited time. Does not train on requests, but they are kept and may be reviewed for misuse.
  'durga-checker': { id: 'subq-savant-1.4-free', family: 'subq', input: 0.1, output: 0.3, via: 'go',
    backup: { id: '@cf/zai-org/glm-4.7-flash', family: 'glm', input: 0.0605, output: 0.4, via: 'cf' } },
  // Free on Go in exchange for letting the provider use prompts to improve the model: only made-up test data goes through Durga.
  'durga-retry': { id: 'iceman-contributor-free', family: 'iceman', input: 0.1, output: 0.3, via: 'go',
    backup: { id: '@cf/google/gemma-4-26b-a4b-it', family: 'gemma', input: 0.1, output: 0.3, via: 'cf', extra: { chat_template_kwargs: { enable_thinking: false } } } },
};
/** The dearest of a model and its backup, for holds made before we know which one answers. */
const worst = (m: Model) => m.backup ? { input: Math.max(m.input, m.backup.input), output: Math.max(m.output, m.backup.output) } : m;
/** Go's newer address first; the older one is still served. */
const GO = ['https://opencode.ai/inference/go/openai/v1', 'https://opencode.ai/zen/go/v1'];
const GO_WAIT = 240_000; // ms

/** One model, one try. Go is asked at its newer address first; the older one is still served. */
async function once(env: Env, m: Model, input: any): Promise<Response> {
  if (m.via === 'cf') return (env.AI as any).run(m.id, { ...m.extra, ...input }, { returnRawResponse: true });
  const key = env.OPENCODE_GO_KEY;
  if (typeof key !== 'string' || !key) throw new Error('No Go key is saved.');
  // Go asks each app to name itself and send a session ID per conversation. One call is one conversation here.
  const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'user-agent': 'durga/1.0', 'x-opencode-session': crypto.randomUUID() };
  let r: Response | null = null;
  for (const base of GO) {
    r = await fetch(`${base}/chat/completions`, { method: 'POST', signal: AbortSignal.timeout(GO_WAIT), headers, body: JSON.stringify({ ...m.extra, ...input, model: m.id }) });
    if (r.status !== 404) return r;
    await r.body?.cancel();
  }
  return r!;
}

/**
 * Calls a model, and its backup when the first one fails before answering. Only family and status are logged, never text or keys.
 * If both fail, the last refusal is returned (or the error thrown) so the caller can say why.
 */
async function call(env: Env, model: Model, input: any): Promise<{ reply: Response; used: Model }> {
  let last: { reply: Response; used: Model } | null = null, error: unknown = null;
  for (const m of model.backup ? [model, model.backup] : [model]) {
    try {
      const reply = await once(env, m, input);
      if (reply.ok && reply.body) return { reply, used: m };
      const why = reply.body ? (await reply.text()).slice(0, 300) : '';
      console.warn('A model refused', m.family, reply.status, spent(why) ? 'allowance used up' : '');
      last = { reply: new Response(why, { status: reply.status }), used: m };
    } catch (e) { console.warn('A model did not answer', m.family, (e as Error)?.name ?? 'unknown'); error = e; }
  }
  if (last) return last;
  throw error ?? new Error('The AI model did not answer.');
}

// `extra` keeps the two writers from thinking past their answer space. The checker keeps thinking: without it, it refused a correct fix.
const MAX_BODY = 600_000, MAX_OUTPUT = 8_000; // bytes, tokens
const WRAPPER = 2_000; // tokens the model's own chat format may add
// The free allowance is 10,000 neurons a day for the whole account, worth $0.11.
// micro-dollars, per installation. The day cap allows about ten full runs at list prices (a run costs about $0.04).
// Holds count every input byte as a token, about 3-4 times too many, so a run needs room above its true cost: $0.10 a run.
// $1.00 a day (owner's choice, 21 Dec, with 25 runs a day). These are estimates on a flat Go plan, not money spent.
export const PER_JOB = 100_000, PER_DAY = 1_000_000;
const spent = (message: string) => /daily free allocation|neurons/i.test(message);
const SPENT = "Today's free AI allowance is used up. It starts again at midnight UTC.";

const say = (status: number, message: string) => Response.json({ error: { message, type: 'durga_gateway' } }, { status });
export const cost = (m: { input: number; output: number }, input: number, output: number) => Math.ceil(input * m.input + output * m.output);

/** Text only. An image link is a few bytes to send but can cost thousands of tokens. */
const textOnly = (messages: any[]) => messages.every((m) => m && typeof m === 'object' && (m.content == null || typeof m.content === 'string' ||
  (Array.isArray(m.content) && m.content.every((p: any) => p?.type === 'text' && typeof p.text === 'string'))));

/** Asks a model on behalf of a department, inside the Worker. Same limits, same books. */
export async function askModel(env: Env, name: string, system: string, user: string, maxTokens: number,
  books: { hold(n: number, perJob: number, perDay: number): { id: string } | { refused: string }; settle(id: string, n: number): Promise<void> }): Promise<{ text: string; use: ModelUse }> {
  const model = MODELS[name], messages = [{ role: 'system', content: system }, { role: 'user', content: user }], maxOut = Math.min(maxTokens, MAX_OUTPUT);
  const held = books.hold(cost(worst(model), new TextEncoder().encode(JSON.stringify(messages)).length + WRAPPER, maxOut), PER_JOB, PER_DAY);
  if ('refused' in held) throw new BudgetSpent(held.refused);
  let out: any, used = model;
  try {
    const c = await call(env, model, { messages, max_tokens: maxOut });
    used = c.used;
    if (!c.reply.ok) { const why = (await c.reply.text()).slice(0, 300); throw new Error(spent(why) ? why : `The AI model refused (${c.reply.status}).`); }
    out = await c.reply.json();
  } catch (error) { await books.settle(held.id, 0); throw spent((error as Error).message) ? new BudgetSpent(SPENT) : error; }
  const r = out?.result ?? out, u = r?.usage, text = r?.choices?.[0]?.message?.content ?? r?.response, known = u?.prompt_tokens >= 0 && u?.completion_tokens >= 0;
  if (known) await books.settle(held.id, cost(used, u.prompt_tokens, u.completion_tokens));
  // An empty answer is passed on as empty text: the maker's retry or the checker's second try deals with it. Only sizes are logged, never text.
  if (typeof text !== 'string' || !text) console.warn('A model sent an empty answer', used.family, r?.choices?.[0]?.finish_reason ?? 'unknown', known ? u.completion_tokens : 'unknown', maxOut);
  return { text: typeof text === 'string' ? text : '', use: { model: used.id, family: used.family, inputTokens: known ? u.prompt_tokens : 0, outputTokens: known ? u.completion_tokens : 0, costUsd: known ? cost(used, u.prompt_tokens, u.completion_tokens) / 1e6 : 0 } };
}
export class BudgetSpent extends Error {}

export async function gateway(request: Request, env: Env, now = Date.now()): Promise<Response> {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const job: Job | null = token ? await readToken(env.JOB_SECRET, token, now) : null;
  if (!job || job.kind !== 'build') return say(401, 'This job token is not valid.');
  const raw = await request.text();
  const bytes = new TextEncoder().encode(raw).length;
  if (bytes > MAX_BODY) return say(413, 'The request is too large.');
  let body: any;
  try { body = JSON.parse(raw); } catch { return say(400, 'The request is not JSON.'); }
  const model = Object.hasOwn(MODELS, body?.model) ? MODELS[body.model] : undefined;
  if (!model) return say(400, 'This model is not allowed.');
  if (!Array.isArray(body.messages) || !textOnly(body.messages)) return say(400, 'messages must be a list of text messages.');

  const maxOut = Math.min(Number.isInteger(body.max_tokens) && body.max_tokens > 0 ? body.max_tokens : MAX_OUTPUT, MAX_OUTPUT);
  const store = env.INSTALLATIONS.getByName(job.installationId);
  // A token covers at least one byte, so bytes are a safe upper limit. Characters are not: one emoji can be several tokens.
  const most = cost(worst(model), bytes + WRAPPER, maxOut);
  const held = await store.reserve(job, most, PER_JOB, PER_DAY);
  if ('refused' in held) return say(429, held.refused);

  const input: any = { messages: body.messages, max_tokens: maxOut, stream: body.stream === true };
  for (const k of ['tools', 'tool_choice', 'temperature', 'top_p', 'response_format', 'stop']) if (body[k] !== undefined) input[k] = body[k];
  if (input.stream) input.stream_options = { include_usage: true };
  let reply: Response, used = model;
  try {
    ({ reply, used } = await call(env, model, input));
  } catch (error) {
    console.error('Model call failed', model.family, spent((error as Error).message) ? 'allowance used up' : (error as Error).name);
    await store.settle(held.id, 0);
    return spent((error as Error).message) ? say(429, SPENT) : say(502, 'The AI model did not answer.');
  }
  if (!reply.ok || !reply.body) {
    const why = reply.body ? (await reply.text()).slice(0, 300) : '';
    console.error('Model refused', used.family, reply.status);
    await store.settle(held.id, 0);
    return spent(why) ? say(429, SPENT) : say(reply.status === 429 ? 503 : 502, 'The AI model did not answer.');
  }
  const bill = async (u: any) => {
    // No usage figure means the held maximum stays on the books. We never guess low.
    if (!(u?.prompt_tokens >= 0 && u?.completion_tokens >= 0)) return;
    const real = cost(used, u.prompt_tokens, u.completion_tokens);
    // Should be impossible. If it happens, the true cost is recorded and the next call is refused.
    if (real > most) console.error('A model call cost more than was held', model.family, real, most);
    await store.settle(held.id, real);
  };
  if (!input.stream) {
    const out: any = await reply.json();
    const result = out.result ?? out;
    await bill(result.usage);
    return Response.json({ ...result, model: body.model });
  }
  let tail = '', usage: any = null;
  const dec = new TextDecoder();
  const watch = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, c) {
      c.enqueue(chunk);
      const lines = (tail + dec.decode(chunk, { stream: true })).split('\n');
      tail = lines.pop() ?? '';
      for (const l of lines) if (l.startsWith('data: {') && l.includes('"usage"')) {
        try { usage = JSON.parse(l.slice(6)).usage ?? usage; } catch { console.warn('Unreadable usage line from the model'); }
      }
    },
    async flush() { await bill(usage); },
  });
  return new Response(reply.body.pipeThrough(watch), { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
}
