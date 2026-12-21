// What an agent may hand back. Runs in the Worker, so the agent cannot skip it.
export interface FileChange { path: string; /** null deletes the file */ content: string | null }
export interface Finding { rule: string; file: string; line: number; note: string }

export const MAX_FILES = 6;
const MAX_FILE = 100_000;
const CLEAN_PATH = /^(?!.*(?:^|\/)\.)(?!.*\/\/)[A-Za-z0-9_\-./]{1,200}$/; // no hidden files, "..", or odd characters

export function readChanges(value: unknown): FileChange[] | null {
  if (!Array.isArray(value)) return null;
  const ok = value.every((f) => f && typeof f.path === 'string' && (f.content === null || typeof f.content === 'string'));
  return ok ? value.map(({ path, content }) => ({ path, content })) : null;
}

/** Reasons to refuse the change. Empty means it may be committed. `before` is the current text of each file, or null if new. */
export function checkPatch(changes: FileChange[], allowedFiles: string[], before: Map<string, string | null>): string[] {
  const bad: string[] = [];
  if (changes.length === 0) bad.push('Nothing was changed.');
  if (changes.length > MAX_FILES) bad.push(`${changes.length} files were changed. The limit is ${MAX_FILES}.`);
  if (new Set(changes.map((c) => c.path)).size !== changes.length) bad.push('The same file appears twice.');
  for (const { path, content } of changes) {
    if (!CLEAN_PATH.test(path)) { bad.push('A file path is not allowed.'); continue; }
    if (path.startsWith('proof/')) bad.push(`${path} is a protected test.`);
    else if (!path.startsWith('shop/') || !allowedFiles.includes(path)) bad.push(`${path} is outside this ticket.`);
    if (content !== null && content.length > MAX_FILE) bad.push(`${path} is too large.`);
    if (content !== null && content === before.get(path)) bad.push(`${path} was not really changed.`);
    if (content !== null && hiddenErrors(content) > hiddenErrors(before.get(path) ?? '')) bad.push(`${path} hides an error with an empty catch.`);
  }
  return bad;
}

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'`\\])\/\/[^\n]*/g, '$1');
export const hiddenErrors = (code: string) => {
  const c = stripComments(code);
  return (c.match(/(?<!\.)\bcatch\s*(?:\([^)]*\))?\s*\{\s*;*\s*\}/g) ?? []).length +
    (c.match(/\.catch\(\s*(?:function\s*\([^)]*\)|\(?[\w\s,]*\)?\s*=>)\s*\{\s*;*\s*\}\s*\)/g) ?? []).length;
};

const RULES: [string, RegExp, string][] = [
  ['secret', /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bATATT[\w-]{20,}|\bATCTT[\w-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bsk-[\w-]{20,}|\bxox[abpr]-[\w-]{10,}/, 'This looks like a secret key.'],
  ['secret', /\b(?:api[_-]?key|secret|password|token)\b['"]?\s*[:=]\s*['"][A-Za-z0-9+/_=-]{16,}['"]/i, 'This looks like a hard-coded secret.'],
  ['runs-text-as-code', /\beval\s*\(|\bnew\s+Function\s*\(|\bset(?:Timeout|Interval)\s*\(\s*['"`]/, 'This runs text as code.'],
  ['unsafe-html', /\.(?:innerHTML|outerHTML)\s*\+?=(?!=)|\.insertAdjacentHTML\s*\(|\bdocument\.write(?:ln)?\s*\(/, 'This puts text into the page as HTML.'],
  ['unsafe-link', /javascript\s*:/i, 'This link runs code.'],
  ['outside-call', /(?:\bfetch\s*\(|\bimport\s*\(?|\bfrom\s+|\bsrc\s*=|\bnew\s+(?:WebSocket|EventSource|XMLHttpRequest)\b|\bsendBeacon\s*\()[^\n]{0,80}?(?:https?:|wss?:)?\/\/[a-z0-9]/i, 'This contacts another site.'],
];
/** Plain pattern scan. It finds obvious problems only; a second model and a person still look. */
export function scan(changes: FileChange[]): Finding[] {
  return changes.flatMap(({ path, content }) => (content ?? '').split('\n').flatMap((text, i) =>
    RULES.filter(([, re]) => re.test(text)).map(([rule, , note]) => ({ rule, file: path, line: i + 1, note }))));
}
