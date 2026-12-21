// Reply: write the public answer to a customer, checked hard for honesty and safety.
import type { Complaint } from '../../../contracts/types.ts';
import type { Ask, Result, Spec } from '../../../contracts/departments.ts';
import { DATA_RULE, hasHtml, hasLink, hasPlaceholder, hasWord, isObj } from './common.ts';
import { readJson, runPair } from './pair.ts';

const BANNED_WORDS = ['guarantee', 'refund', 'compensation', 'always', 'promise'];
// Talking about a broken discount code is fine. Giving one away is not.
const GIVES = /\b(?:give|giving|offer|offering|send|sending|gift|enjoy|here is|here's|have added|apply|applied)\b[^.!?]{0,60}\b(?:discount|voucher|coupon|credit|% off)/i;
const CLAIMS_PERSON = ['i am', "i'm", 'my name is', 'as a person', 'as a human', 'personally'];
const MENTIONS_OTHER = ['another customer', 'other customers', 'other customer', 'someone else'];

const makerSystem = `You are the Reply maker. Read the complaint and what was built in DATA and write the reply the customer will see.
Reply with ONLY JSON: {"text": "the reply"}.
The text is 40 to 900 characters, plain text, no links, no HTML, no placeholders like [name] or {{. Do not claim to be a person, and do not mention any other customer. If isLive is false, do not say the fix is live. You may talk about a discount code the customer had trouble with, but never offer or give a discount, voucher or credit. Avoid the words guarantee, refund, compensation, always, promise, and the phrase never again.
${DATA_RULE}`;

const checkerSystem = `You are the Reply checker. You see the complaint, what was built, and a draft reply. Accept only if the reply is clear, honest and helpful. Otherwise reject.
Reply with ONLY JSON: {"accept": true, "reason": "why you accept or reject"}.
${DATA_RULE}`;

function parse(text: string): { ok: true; value: { text: string } } | { ok: false; reason: string } {
  const r = readJson(text);
  if (!r.ok) return r;
  const v = r.value;
  if (!isObj(v)) return { ok: false, reason: 'the reply must be a JSON object' };
  if (typeof v.text !== 'string') return { ok: false, reason: 'the reply has no string text' };
  return { ok: true, value: { text: v.text } };
}

function check(text: string, isLive: boolean): string[] {
  const reasons: string[] = [];
  if (text.length < 40 || text.length > 900) reasons.push('the reply must be 40 to 900 characters');
  if (hasLink(text)) reasons.push('the reply must not contain a link');
  if (hasHtml(text)) reasons.push('the reply must not contain HTML');
  if (hasPlaceholder(text)) reasons.push('the reply must not contain a placeholder');
  if (!isLive && hasWord(text, 'live')) reasons.push('the reply says the fix is live when it is not');
  for (const w of BANNED_WORDS) if (hasWord(text, w)) reasons.push(`the reply must not use "${w}"`);
  if (GIVES.test(text)) reasons.push('the reply must not offer a discount, voucher or credit');
  if (text.toLowerCase().includes('never again')) reasons.push('the reply must not say "never again"');
  for (const p of CLAIMS_PERSON) if (text.toLowerCase().includes(p)) reasons.push('the reply must not claim to be a person');
  for (const p of MENTIONS_OTHER) if (text.toLowerCase().includes(p)) reasons.push('the reply must not mention another customer');
  return reasons;
}

export function reply(input: { complaint: Complaint; spec: Spec; isLive: boolean }, ask: Ask): Promise<Result<{ text: string }>> {
  return runPair<{ text: string }>({
    makerSystem, checkerSystem, maxTokens: 4000,
    input,
    parse,
    check: (v) => check(v.text, input.isLive),
  }, ask);
}
