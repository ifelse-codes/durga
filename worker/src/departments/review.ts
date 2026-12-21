// Review: the checker-only release gate. One try, plus one retry if the format is wrong.
import type { ModelUse, Requirement, Review } from '../../../contracts/types.ts';
import type { Ask, Result } from '../../../contracts/departments.ts';
import { DATA_RULE, data } from './common.ts';

type State = 'SHIPPED' | 'PARTIAL' | 'NOT-BUILT';
type ReviewOut = Pick<Review, 'verdict' | 'defects' | 'requirements' | 'inputsSha'>;

const system = `You are the Review checker. You review a change for release. Look at the requirements, the diff and the proof in DATA and give a verdict.
Reply in plain text: a short review, then numbered defects as "1. ..." (skip if none), then one line per requirement as "R1: SHIPPED" (use SHIPPED, PARTIAL or NOT-BUILT), then exactly these last two lines:
Verdict: ACCEPT
Review-Inputs-SHA: <the given sha>
ACCEPT means every requirement is SHIPPED and there are no defects. Any PARTIAL or NOT-BUILT, or any defect, requires REJECT. REJECT is a valid verdict.
${DATA_RULE}`;

function parseReview(text: string, reqIds: string[], inputsSha: string): { ok: true; value: ReviewOut } | { ok: false; reason: string } {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (lines.length < 2) return { ok: false, reason: 'the review must end with a Verdict line and a Review-Inputs-SHA line' };
  const shaLine = lines[lines.length - 1];
  const verdictLine = lines[lines.length - 2];
  const shaM = /^Review-Inputs-SHA: (.+)$/.exec(shaLine);
  if (!shaM) return { ok: false, reason: 'the last line must be "Review-Inputs-SHA: <sha>"' };
  if (shaM[1] !== inputsSha) return { ok: false, reason: 'the Review-Inputs-SHA does not match the given sha' };
  let verdict: 'ACCEPT' | 'REJECT';
  if (verdictLine === 'Verdict: ACCEPT') verdict = 'ACCEPT';
  else if (verdictLine === 'Verdict: REJECT') verdict = 'REJECT';
  else return { ok: false, reason: 'the line before the sha must be exactly "Verdict: ACCEPT" or "Verdict: REJECT"' };

  const body = lines.slice(0, lines.length - 2);
  const states = new Map<string, State>();
  const defects: string[] = [];
  for (const line of body) {
    const rm = /^(\S+): (SHIPPED|PARTIAL|NOT-BUILT)$/.exec(line);
    if (rm) {
      const id = rm[1];
      const state = rm[2] as State;
      if (!reqIds.includes(id)) return { ok: false, reason: `requirement ${id} is not in the request` };
      if (states.has(id)) return { ok: false, reason: `requirement ${id} appears more than once` };
      states.set(id, state);
      continue;
    }
    const dm = /^\d+\.\s*(.*)$/.exec(line);
    if (dm) defects.push(dm[1]);
  }
  for (const id of reqIds) if (!states.has(id)) return { ok: false, reason: `requirement ${id} has no line` };
  return { ok: true, value: { verdict, defects, requirements: reqIds.map((id) => ({ id, state: states.get(id)! })), inputsSha } };
}

function contradiction(v: ReviewOut): string | null {
  if (v.verdict !== 'ACCEPT') return null;
  for (const r of v.requirements) if (r.state !== 'SHIPPED') return `ACCEPT contradicts ${r.id}: ${r.state}`;
  if (v.defects.length > 0) return 'ACCEPT contradicts the listed defects';
  return null;
}

export async function review(input: { commit: string; requirements: Requirement[]; diff: string; proof: string; inputsSha: string }, ask: Ask): Promise<Result<ReviewOut>> {
  const reqIds = input.requirements.map((r) => r.id);
  const tries: Result<ReviewOut>['tries'] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const user = attempt === 0
      ? data(input)
      : `Your first review was refused because: ${tries[0].reason}. Review again with the correct format.\n\n${data(input)}`;

    let made: string;
    let use: ModelUse;
    try {
      const r = await ask({ role: 'checker', system, user, maxTokens: 5000 });
      made = r.text;
      use = r.use;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      tries.push({ made: '', reason: 'the review did not answer', refusedBy: 'error', uses: [] });
      break;
    }

    const parsed = parseReview(made, reqIds, input.inputsSha);
    if (!parsed.ok) {
      tries.push({ made, reason: parsed.reason, refusedBy: 'code', uses: [use] });
      if (attempt === 0) continue;
      break;
    }
    const why = contradiction(parsed.value);
    if (why !== null) {
      tries.push({ made, reason: why, refusedBy: 'code', uses: [use] });
      break;
    }
    tries.push({ made, reason: null, refusedBy: null, uses: [use] });
    return { value: parsed.value, tries };
  }
  return { value: null, tries };
}
