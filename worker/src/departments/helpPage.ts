// Help page: write one new help entry, or extend an existing one.
import type { Ask, Result, Spec } from '../../../contracts/departments.ts';
import { DATA_RULE, hasHtml, hasLink, isObj } from './common.ts';
import { readJson, runPair } from './pair.ts';

const SLUG = /^[a-z][a-z-]{2,30}$/;

const makerSystem = `You are the Help Page maker. Read the specification and the existing help entries in DATA and write a new help entry.
Reply with ONLY JSON: {"id": "a-slug", "question": "a question?", "answer": "the answer"}.
The id is an existing entry id or a new slug of 3 to 31 lowercase letters and hyphens, with no digits, such as discount-codes. Change an existing entry when it already covers the subject. Say only what the specification says: never describe messages, colours or steps you have not seen. The question is under 120 characters and ends with ?. The answer is 20 to 600 characters, no links, no HTML.
${DATA_RULE}`;

const checkerSystem = `You are the Help Page checker. You see the specification, the existing entries, and a new entry. Accept only if the entry is correct and helpful. Otherwise reject.
Reply with ONLY JSON: {"accept": true, "reason": "why you accept or reject"}.
${DATA_RULE}`;

function parse(text: string): { ok: true; value: { id: string; question: string; answer: string } } | { ok: false; reason: string } {
  const r = readJson(text);
  if (!r.ok) return r;
  const v = r.value;
  if (!isObj(v)) return { ok: false, reason: 'the reply must be a JSON object' };
  if (typeof v.id !== 'string') return { ok: false, reason: 'the reply has no string id' };
  if (typeof v.question !== 'string') return { ok: false, reason: 'the reply has no string question' };
  if (typeof v.answer !== 'string') return { ok: false, reason: 'the reply has no string answer' };
  return { ok: true, value: { id: v.id, question: v.question, answer: v.answer } };
}

function check(h: { id: string; question: string; answer: string }, current: { id: string; question: string; answer: string }[]): string[] {
  const reasons: string[] = [];
  const known = current.some((c) => c.id === h.id);
  if (!known && !SLUG.test(h.id)) reasons.push('the id must be an existing id or a new lowercase slug');
  if (h.question.length >= 120) reasons.push('the question must be under 120 characters');
  if (!h.question.endsWith('?')) reasons.push('the question must end with ?');
  if (h.answer.length < 20 || h.answer.length > 600) reasons.push('the answer must be 20 to 600 characters');
  if (hasLink(h.question) || hasLink(h.answer)) reasons.push('the entry must not contain a link');
  if (hasHtml(h.question) || hasHtml(h.answer)) reasons.push('the entry must not contain HTML');
  return reasons;
}

export function helpPage(input: { spec: Spec; current: { id: string; question: string; answer: string }[] }, ask: Ask): Promise<Result<{ id: string; question: string; answer: string }>> {
  return runPair<{ id: string; question: string; answer: string }>({
    makerSystem, checkerSystem, maxTokens: 4000,
    input,
    parse,
    check: (v) => check(v, input.current),
  }, ask);
}
