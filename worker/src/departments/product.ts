// Product: turn one problem into a specification with concrete, visible requirements.
import type { Complaint, Problem } from '../../../contracts/types.ts';
import type { Ask, Result, Spec } from '../../../contracts/departments.ts';
import { DATA_RULE, hasWord, isObj } from './common.ts';
import { readJson, runPair } from './pair.ts';

interface RequirementMade { when: string; then: string }
interface SpecMade { title: string; summary: string; notDoing: string[]; requirements: RequirementMade[] }

const VAGUE = ['fast', 'better', 'improved', 'user-friendly', 'properly', 'correctly', 'works', 'seamless', 'robust'];

const makerSystem = `You are the Product maker. Read the problem in DATA and write a specification.
Reply with ONLY JSON: {"title": "a title", "summary": "what this does", "requirements": [{"when": "the situation", "then": "what the person sees on the page"}], "notDoing": ["what is out of scope"]}.
Ask only for what the customers complained about: the page should do what they expected, in the way it already does when nothing goes wrong. Never ask for new messages, banners, tooltips, colours, buttons or features, and never quote wording you have not seen. You have not seen the page, so describe what appears, not its exact text.
"when" is what the shopper does, with the exact thing the customer typed or ordered that failed, written as they wrote it and not in its corrected form. Never put two examples in one requirement. "then" is what they see. Put everything you were tempted to add in notDoing.
Write 1 to 4 requirements, and prefer 1 or 2. Each "when" and "then" is non-empty, under 200 characters, and different from the other. Each "then" names something specific a person can see on the page.
${DATA_RULE}`;

const checkerSystem = `You are the Product checker. You see the problem and a proposed specification. Accept only if the requirements are specific, testable, each "then" describes something visible on the page, and nothing in them goes beyond what the customers complained about. A new message, banner, tooltip or feature nobody asked for means reject. Otherwise reject.
Reply with ONLY JSON: {"accept": true, "reason": "why you accept or reject"}.
${DATA_RULE}`;

function parse(text: string): { ok: true; value: SpecMade } | { ok: false; reason: string } {
  const r = readJson(text);
  if (!r.ok) return r;
  const v = r.value;
  if (!isObj(v)) return { ok: false, reason: 'the reply must be a JSON object' };
  if (typeof v.title !== 'string') return { ok: false, reason: 'the reply has no string title' };
  if (typeof v.summary !== 'string') return { ok: false, reason: 'the reply has no string summary' };
  if (!Array.isArray(v.notDoing)) return { ok: false, reason: 'the reply has no notDoing list' };
  const notDoing: string[] = [];
  for (let i = 0; i < v.notDoing.length; i++) {
    if (typeof v.notDoing[i] !== 'string') return { ok: false, reason: `notDoing ${i + 1} is not a string` };
    notDoing.push(v.notDoing[i]);
  }
  if (!Array.isArray(v.requirements)) return { ok: false, reason: 'the reply has no requirements list' };
  const requirements: RequirementMade[] = [];
  for (let i = 0; i < v.requirements.length; i++) {
    const item = v.requirements[i];
    if (!isObj(item)) return { ok: false, reason: `requirement ${i + 1} is not an object` };
    if (typeof item.when !== 'string') return { ok: false, reason: `requirement ${i + 1} has no string "when"` };
    if (typeof item.then !== 'string') return { ok: false, reason: `requirement ${i + 1} has no string "then"` };
    requirements.push({ when: item.when, then: item.then });
  }
  return { ok: true, value: { title: v.title, summary: v.summary, notDoing, requirements } };
}

function check(spec: SpecMade): string[] {
  const reasons: string[] = [];
  if (spec.requirements.length < 1 || spec.requirements.length > 4) reasons.push('there must be 1 to 4 requirements');
  for (let i = 0; i < spec.requirements.length; i++) {
    const r = spec.requirements[i];
    if (r.when.length === 0) reasons.push(`requirement ${i + 1} has an empty "when"`);
    if (r.then.length === 0) reasons.push(`requirement ${i + 1} has an empty "then"`);
    if (r.when.length >= 200) reasons.push(`requirement ${i + 1} "when" is 200 characters or more`);
    if (r.then.length >= 200) reasons.push(`requirement ${i + 1} "then" is 200 characters or more`);
    if (r.when === r.then) reasons.push(`requirement ${i + 1} has the same "when" and "then"`);
    for (const w of VAGUE) if (hasWord(r.then, w)) reasons.push(`requirement ${i + 1} "then" uses the vague word "${w}"`);
  }
  return reasons;
}

export async function product(problem: Problem, complaints: Complaint[], ask: Ask): Promise<Result<Spec>> {
  const r = await runPair<SpecMade>({
    makerSystem, checkerSystem, maxTokens: 4000,
    input: { problem, complaints },
    parse,
    check,
  }, ask);
  return {
    value: r.value ? {
      title: r.value.title, summary: r.value.summary, notDoing: r.value.notDoing,
      requirements: r.value.requirements.map((q, i) => ({ id: `R${i + 1}`, when: q.when, then: q.then })),
    } : null,
    tries: r.tries,
  };
}
