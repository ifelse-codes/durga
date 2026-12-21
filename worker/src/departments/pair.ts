// The shared maker/checker loop. Every department that has a maker runs through this.
import type { Ask, Result } from '../../../contracts/departments.ts';
import type { ModelUse } from '../../../contracts/types.ts';
import { data, isObj } from './common.ts';

export interface PairJob<T> {
  /** The maker system prompt, also used for the retry. Holds the DATA rule. */
  makerSystem: string;
  /** The checker system prompt. Holds the DATA rule. */
  checkerSystem: string;
  maxTokens: number;
  /** The raw inputs, shown to both hands as DATA. */
  input: unknown;
  /** Strictly read the maker's text into T. Unknown fields are dropped, wrong types refused. */
  parse: (text: string) => { ok: true; value: T } | { ok: false; reason: string };
  /** How the checker sees the answer, when that is easier to read than T itself. */
  show?: (value: T) => unknown;
  /** Code checks. Every failing reason is returned; empty means pass. */
  check: (value: T) => string[];
}

type Read = { ok: true; value: unknown } | { ok: false; reason: string };

/** Accept one optional ```json fence and nothing else around the JSON. Never repair or guess. */
export function readJson(text: string): Read {
  const trimmed = text.trim();
  if (trimmed.startsWith('```')) {
    const m = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```[ \t]*$/.exec(trimmed);
    if (!m) return { ok: false, reason: 'the reply has a code fence that is not closed properly' };
    return parse(m[1]);
  }
  return parse(trimmed);
}

function parse(s: string): Read {
  try { return { ok: true, value: JSON.parse(s) }; } catch { return { ok: false, reason: 'the reply is not valid JSON' }; }
}

type Verdict = { ok: true; accept: boolean; reason: string } | { ok: false; reason: string };

function readVerdict(text: string): Verdict {
  const r = readJson(text);
  if (!r.ok) return { ok: false, reason: 'the checker did not reply with JSON' };
  const v = r.value;
  if (!isObj(v)) return { ok: false, reason: 'the checker reply is not an object' };
  if (typeof v.accept !== 'boolean') return { ok: false, reason: 'the checker reply has no boolean "accept"' };
  if (typeof v.reason !== 'string') return { ok: false, reason: 'the checker reply has no string "reason"' };
  return { ok: true, accept: v.accept, reason: v.reason };
}

const failed = (made: string, reason: string, refusedBy: 'code' | 'checker' | 'error', uses: ModelUse[]) => ({ made, reason, refusedBy, uses });

/**
 * Two tries at most. Try 1 uses role `maker`; try 2 uses role `retry` and is told the exact reason
 * try 1 was refused. A code-check failure costs no checker call. A thrown `ask` becomes a plain
 * `error` refusal, and only the error message is logged.
 */
export async function runPair<T>(job: PairJob<T>, ask: Ask): Promise<Result<T>> {
  const tries: Result<T>['tries'] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const isRetry = attempt === 1;
    const role: 'maker' | 'retry' = isRetry ? 'retry' : 'maker';
    const user = isRetry
      ? `Your first answer was refused because: ${tries[0].reason}. Reply again with only the JSON.\n\n${data(job.input)}`
      : data(job.input);

    let made: string;
    let makerUse: ModelUse;
    try {
      const r = await ask({ role, system: job.makerSystem, user, maxTokens: job.maxTokens });
      made = r.text;
      makerUse = r.use;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      tries.push(failed('', 'the model did not answer', 'error', []));
      break;
    }

    const parsed = job.parse(made);
    if (!parsed.ok) {
      tries.push(failed(made, parsed.reason, 'code', [makerUse]));
      if (attempt === 0) continue;
      break;
    }

    const reasons = job.check(parsed.value);
    if (reasons.length > 0) {
      tries.push(failed(made, reasons.join(' '), 'code', [makerUse]));
      if (attempt === 0) continue;
      break;
    }

    let checkerText: string;
    let checkerUse: ModelUse;
    try {
      const question = { role: 'checker' as const, system: job.checkerSystem, user: data({ input: job.input, made: job.show ? job.show(parsed.value) : parsed.value }), maxTokens: job.maxTokens };
      let cr = await ask(question);
      // A checker that says nothing, or not in the JSON asked for, has not judged anything. It is asked once more with a reminder,
      // never repaired or guessed. Both calls are paid for.
      if (!readVerdict(cr.text).ok) {
        const again = await ask({ ...question, user: `${question.user}\n\nYour last reply was not the JSON asked for. Reply with ONLY the JSON object: {"accept": true or false, "reason": "..."}` });
        cr = { text: again.text, use: { ...again.use, inputTokens: again.use.inputTokens + cr.use.inputTokens, outputTokens: again.use.outputTokens + cr.use.outputTokens, costUsd: again.use.costUsd + cr.use.costUsd } };
      }
      checkerText = cr.text;
      checkerUse = cr.use;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      tries.push(failed(made, 'the checker did not answer', 'error', [makerUse]));
      break;
    }
    const verdict = readVerdict(checkerText);
    if (!verdict.ok) {
      tries.push(failed(made, verdict.reason, 'checker', [makerUse, checkerUse]));
      if (attempt === 0) continue;
      break;
    }
    if (!verdict.accept) {
      tries.push(failed(made, verdict.reason, 'checker', [makerUse, checkerUse]));
      if (attempt === 0) continue;
      break;
    }
    tries.push({ made, reason: null, refusedBy: null, uses: [makerUse, checkerUse] });
    return { value: parsed.value, tries };
  }
  return { value: null, tries };
}
