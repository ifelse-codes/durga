// Lesson: distil what happened into a short lesson for the memory.
import type { Ask, Result } from '../../../contracts/departments.ts';
import { DATA_RULE, isObj } from './common.ts';
import { readJson, runPair } from './pair.ts';

const makerSystem = `You are the Lessons maker. Read what happened in DATA and write a short lesson for the team.
Reply with ONLY JSON: {"title": "the lesson title", "body": "the lesson body"}.
The title is under 100 characters. The body is 40 to 1200 characters. Use no numbers that do not appear in the input.
${DATA_RULE}`;

const checkerSystem = `You are the Lessons checker. You see what happened and a draft lesson. Accept only if the lesson is accurate and useful. Otherwise reject.
Reply with ONLY JSON: {"accept": true, "reason": "why you accept or reject"}.
${DATA_RULE}`;

function parse(text: string): { ok: true; value: { title: string; body: string } } | { ok: false; reason: string } {
  const r = readJson(text);
  if (!r.ok) return r;
  const v = r.value;
  if (!isObj(v)) return { ok: false, reason: 'the reply must be a JSON object' };
  if (typeof v.title !== 'string') return { ok: false, reason: 'the reply has no string title' };
  if (typeof v.body !== 'string') return { ok: false, reason: 'the reply has no string body' };
  return { ok: true, value: { title: v.title, body: v.body } };
}

const numbers = (s: string): string[] => s.match(/\d+/g) ?? [];

function check(m: { title: string; body: string }, input: { title: string; whatHappened: string[]; undone: boolean }): string[] {
  const reasons: string[] = [];
  if (m.title.length >= 100) reasons.push('the title must be under 100 characters');
  if (m.body.length < 40 || m.body.length > 1200) reasons.push('the body must be 40 to 1200 characters');
  const inNums = new Set(numbers(input.title + '\n' + input.whatHappened.join('\n')));
  const seen = new Set<string>();
  for (const n of numbers(m.title + '\n' + m.body)) {
    if (!inNums.has(n) && !seen.has(n)) { reasons.push(`the lesson uses a number that is not in the input`); seen.add(n); }
  }
  return reasons;
}

export function lesson(input: { title: string; whatHappened: string[]; undone: boolean }, ask: Ask): Promise<Result<{ title: string; body: string }>> {
  return runPair<{ title: string; body: string }>({
    makerSystem, checkerSystem, maxTokens: 4000,
    input,
    parse,
    check: (v) => check(v, input),
  }, ask);
}
