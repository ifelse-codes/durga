// Design: choose an approach, name what was rejected, and list the exact files to touch.
import type { Ask, Design, Result, SourceFile, Spec } from '../../../contracts/departments.ts';
import { DATA_RULE, isObj } from './common.ts';
import { readJson, runPair } from './pair.ts';

interface DesignMade {
  approach: string; why: string;
  rejected: { option: string; why: string }[];
  allowedFiles: string[];
}

const makerSystem = `You are the Design maker. Read the specification and the file list in DATA and choose an approach.
Reply with ONLY JSON: {"approach": "what to do", "why": "why this way", "rejected": [{"option": "a rejected approach", "why": "why it is rejected"}], "allowedFiles": ["shop/..."]}.
List 1 to 6 unique file paths from the file list you will change. Each must start with shop/ and not be under shop/test/. Choose the smallest change that meets the requirements: fix the code that is wrong, and add no new messages, elements or features. Reject at least one other approach and say why.
${DATA_RULE}`;

const checkerSystem = `You are the Design checker. You see the specification, the file list, and a proposed approach. Accept only if the approach is sound, fixes the cause, is the smallest change that does so, and touches only files that exist. Otherwise reject.
Reply with ONLY JSON: {"accept": true, "reason": "why you accept or reject"}.
${DATA_RULE}`;

function parse(text: string): { ok: true; value: DesignMade } | { ok: false; reason: string } {
  const r = readJson(text);
  if (!r.ok) return r;
  const v = r.value;
  if (!isObj(v)) return { ok: false, reason: 'the reply must be a JSON object' };
  if (typeof v.approach !== 'string') return { ok: false, reason: 'the reply has no string approach' };
  if (typeof v.why !== 'string') return { ok: false, reason: 'the reply has no string why' };
  if (!Array.isArray(v.rejected)) return { ok: false, reason: 'the reply has no rejected list' };
  const rejected: { option: string; why: string }[] = [];
  for (let i = 0; i < v.rejected.length; i++) {
    const item = v.rejected[i];
    if (!isObj(item)) return { ok: false, reason: `rejected option ${i + 1} is not an object` };
    if (typeof item.option !== 'string') return { ok: false, reason: `rejected option ${i + 1} has no string option` };
    if (typeof item.why !== 'string') return { ok: false, reason: `rejected option ${i + 1} has no string why` };
    rejected.push({ option: item.option, why: item.why });
  }
  if (!Array.isArray(v.allowedFiles)) return { ok: false, reason: 'the reply has no allowedFiles list' };
  const allowedFiles: string[] = [];
  for (let i = 0; i < v.allowedFiles.length; i++) {
    if (typeof v.allowedFiles[i] !== 'string') return { ok: false, reason: `allowedFile ${i + 1} is not a string` };
    allowedFiles.push(v.allowedFiles[i]);
  }
  return { ok: true, value: { approach: v.approach, why: v.why, rejected, allowedFiles } };
}

function check(d: DesignMade, files: SourceFile[]): string[] {
  const reasons: string[] = [];
  if (d.allowedFiles.length < 1 || d.allowedFiles.length > 6) reasons.push('allowedFiles must have 1 to 6 paths');
  const seen = new Set<string>();
  for (const p of d.allowedFiles) {
    if (seen.has(p)) reasons.push(`allowedFiles has the same path twice: ${p}`);
    else seen.add(p);
  }
  const existing = new Set(files.map((f) => f.path));
  for (const p of d.allowedFiles) {
    if (!existing.has(p)) reasons.push(`allowedFile ${p} is not in the files`);
    if (!p.startsWith('shop/')) reasons.push(`allowedFile ${p} does not start with shop/`);
    if (p.startsWith('shop/test/')) reasons.push(`allowedFile ${p} is under shop/test/`);
  }
  if (d.rejected.length < 1) reasons.push('at least one rejected option is required');
  for (let i = 0; i < d.rejected.length; i++) {
    if (d.rejected[i].option.length === 0) reasons.push(`rejected option ${i + 1} has no name`);
    if (d.rejected[i].why.length === 0) reasons.push(`rejected option ${i + 1} has no reason`);
  }
  return reasons;
}

export async function design(spec: Spec, files: SourceFile[], ask: Ask): Promise<Result<Design>> {
  return runPair<Design>({
    makerSystem, checkerSystem, maxTokens: 5000,
    input: { spec, files },
    parse,
    check: (v) => check(v, files),
  }, ask);
}
