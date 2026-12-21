// Support: turn raw complaints into a small set of real problems, each backed by exact quotes.
import type { Complaint, Problem } from '../../../contracts/types.ts';
import type { Ask, Result } from '../../../contracts/departments.ts';
import { DATA_RULE, isObj } from './common.ts';
import { readJson, runPair } from './pair.ts';

interface ProblemMade { title: string; summary: string; quotes: { issueKey: string; text: string }[] }

const makerSystem = `You are the Support maker. Read the customer complaints in DATA and find the underlying problems.
Reply with ONLY a JSON array of 1 to 3 problems, biggest first. Each problem is:
{"title": "a short name", "summary": "what is wrong", "quotes": [{"issueKey": "D-1", "text": "exact words from that complaint"}]}
Every quote must be an exact run of at least 8 characters from the text or summary of the complaint it names. A complaint belongs to at most one problem. Never invent an issueKey.
Each problem has exactly one cause: customers saw the same thing go wrong in the same place. Two different things going wrong are two problems, even when they sound alike (for example, lower case failing in search and lower case failing in a form are two problems). Pick the problems with the most customers and leave the rest out.
${DATA_RULE}`;

const checkerSystem = `You are the Support checker. You see the complaints and the problems a maker found. Accept only if every problem is a real, distinct problem with one cause, and every quote is an exact part of the complaint it names. Reject a problem that mixes different things going wrong. Otherwise reject.
Reply with ONLY JSON: {"accept": true, "reason": "why you accept or reject"}.
${DATA_RULE}`;

function parse(text: string): { ok: true; value: ProblemMade[] } | { ok: false; reason: string } {
  const r = readJson(text);
  if (!r.ok) return r;
  if (!Array.isArray(r.value)) return { ok: false, reason: 'the reply must be a JSON array of problems' };
  const out: ProblemMade[] = [];
  for (let i = 0; i < r.value.length; i++) {
    const item = r.value[i];
    if (!isObj(item)) return { ok: false, reason: `problem ${i + 1} is not an object` };
    if (typeof item.title !== 'string') return { ok: false, reason: `problem ${i + 1} has no string title` };
    if (typeof item.summary !== 'string') return { ok: false, reason: `problem ${i + 1} has no string summary` };
    if (!Array.isArray(item.quotes)) return { ok: false, reason: `problem ${i + 1} has no quotes list` };
    const quotes: { issueKey: string; text: string }[] = [];
    for (let j = 0; j < item.quotes.length; j++) {
      const q = item.quotes[j];
      if (!isObj(q)) return { ok: false, reason: `problem ${i + 1}, quote ${j + 1} is not an object` };
      if (typeof q.issueKey !== 'string') return { ok: false, reason: `problem ${i + 1}, quote ${j + 1} has no string issueKey` };
      if (typeof q.text !== 'string') return { ok: false, reason: `problem ${i + 1}, quote ${j + 1} has no string text` };
      quotes.push({ issueKey: q.issueKey, text: q.text });
    }
    out.push({ title: item.title, summary: item.summary, quotes });
  }
  return { ok: true, value: out };
}

function check(problems: ProblemMade[], complaints: Complaint[]): string[] {
  const reasons: string[] = [];
  if (problems.length < 1 || problems.length > 3) reasons.push('there must be 1 to 3 problems');
  const byKey = new Map(complaints.map((c) => [c.issueKey, c]));
  const owner = new Map<string, number>();
  for (let i = 0; i < problems.length; i++) {
    const p = problems[i];
    if (p.quotes.length === 0) reasons.push(`problem ${i + 1} has no quotes`);
    for (let j = 0; j < p.quotes.length; j++) {
      const q = p.quotes[j];
      const c = byKey.get(q.issueKey);
      if (!c) { reasons.push(`problem ${i + 1}, quote ${j + 1} names an issueKey that is not in the input`); continue; }
      if (q.text.length < 8) { reasons.push(`problem ${i + 1}, quote ${j + 1} is under 8 characters`); continue; }
      if (!c.text.includes(q.text) && !c.summary.includes(q.text)) reasons.push(`problem ${i + 1}, quote ${j + 1} is not an exact part of the complaint it names`);
    }
    for (const q of p.quotes) {
      const prev = owner.get(q.issueKey);
      if (prev !== undefined && prev !== i) reasons.push(`complaint ${q.issueKey} belongs to more than one problem`);
      else owner.set(q.issueKey, i);
    }
  }
  return reasons;
}

export async function support(complaints: Complaint[], ask: Ask): Promise<Result<Problem[]>> {
  const r = await runPair<ProblemMade[]>({
    makerSystem, checkerSystem, maxTokens: 4000,
    input: complaints,
    parse,
    check: (v) => check(v, complaints),
  }, ask);
  return {
    value: r.value ? r.value.map((p, i) => ({ id: `p${i + 1}`, title: p.title, summary: p.summary, quotes: p.quotes })) : null,
    tries: r.tries,
  };
}
