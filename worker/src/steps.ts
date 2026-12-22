// One function per kind of work. Each does its job and returns the event that moves the run on, or null when the answer
// arrives later (a workshop job). Any step may be run twice after a crash, so each one first checks what is already there.
import type { Ask, Departments, Design, Result, Scenario, SourceFile, Spec } from '../../contracts/departments.ts';
import { canShip } from '../../contracts/gate.ts';
import type { MemoryEntry } from '../../contracts/api.ts';
import type { Complaint, Department, DecisionCard, ModelUse, Proof, Run, Verdict } from '../../contracts/types.ts';
import { sha256Hex as sha256 } from './bytes.ts';
import type { BuildSpec, VerifySpec } from './desk.ts';
import { evidence, MAX_TRIES, problemWith, type Event, type Work } from './engine.ts';
import { checkPatch, readChanges, scan, type FileChange } from './patch.ts';

/** Things a run needs to remember that people do not need to see. */
export interface Notes { base: string; main: string; spec: Spec; design: Design; scenario: string; testsCommit: string; pullRequestId: number; lastReason: string; /** sha256 of each approved shop file, taken at go-live, so watching needs no code reads */ liveDigests: Record<string, string>; going: { commit: string; previousCommit: string | null }; planted: string; bad: { commit: string; previous: string } }
export interface Code {
  head(branch: string): Promise<string>; createBranch(name: string, commit: string): Promise<void>; list(commit: string, folder: string): Promise<string[]>;
  readFile(commit: string, path: string): Promise<string | null>; commit(branch: string, parent: string, message: string, changes: FileChange[]): Promise<string>;
  openPullRequest(title: string, description: string, source: string, destination: string): Promise<{ id: number; url: string }>;
  merge(id: number, message: string): Promise<string>;
  setStatus(commit: string, key: string, state: 'INPROGRESS' | 'SUCCESSFUL' | 'FAILED', name: string, description: string, url: string): Promise<void>;
}
/** Every write to Atlassian goes through the Forge app. `key` makes a repeated call return the first answer. */
/** Only what the handbook shows. No complaint text. */
export type HandbookRun = Pick<Run, 'id' | 'number' | 'title' | 'status' | 'blockedReason' | 'pullRequestUrl' | 'releases' | 'links'> & { proofs: Pick<Proof, 'attempt' | 'verdict' | 'workshopUrl' | 'checks'>[] };
export interface Atlassian {
  createIssue(key: string, o: { title: string; spec: Spec; complaints: Complaint[] }): Promise<{ issueKey: string; url: string }>;
  reply(key: string, o: { issueKey: string; text: string }): Promise<void>;
  /** Rewrites the one Confluence handbook page. */
  publish(key: string, o: { entries: MemoryEntry[]; runs: HandbookRun[]; updatedAt: string }): Promise<void>;
}
export interface Shop { live(): Promise<string | null>; save(commit: string, files: Record<string, string>): Promise<void>; goLive(commit: string): Promise<{ previous: string | null }>; /** Back to the version before `commit`. */ undo(commit: string): Promise<void>;
  /** Reads the live shop the way a visitor does. Returns what is wrong, or null. */ check(commit: string, digests: Record<string, string>): Promise<string | null> }
export interface Kit {
  departments: Departments; ask: Ask; code: Code; atlassian: Atlassian; shop: Shop; repoUrl: string;
  /** The branch this installation's shop lives on. Never shared with another installation. */
  mainBranch: string;
  note<K extends keyof Notes>(key: K): Notes[K] | undefined; setNote<K extends keyof Notes>(key: K, value: Notes[K]): void;
  startJob(kind: 'build' | 'verify', spec: BuildSpec | VerifySpec): Promise<void>;
  handoff(h: { department: Department; role: 'maker' | 'checker'; outcome: 'accepted' | 'rejected' | 'error'; received: string; produced: string; reason: string | null; uses: ModelUse[] }): void;
  id(): string; now(): number;
}

/** A plain reason that is safe to show to a person. Any other error is logged and retried. */
export class Stuck extends Error {}
const HOURS = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const asked = <K extends keyof Notes>(kit: Kit, key: K): Notes[K] => { const v = kit.note(key); if (v === undefined) throw new Stuck(`The ${key} of this run is missing.`); return v; };
export const askCard = (run: Run, kit: Kit, reason: string): DecisionCard => ({ id: kit.id(), runId: run.id, kind: 'ask',
  question: `${run.attempt} tries did not work. Should Durga try once more?`, choices: [{ id: 'retry', label: 'Try once more', detail: 'Engineering starts again with this reason.' }, { id: 'stop', label: 'Stop here', detail: 'Nothing ships. Everything is kept.' }],
  proofLine: reason, ifNoAnswer: 'Nothing ships.', commit: run.commit, videoUrl: null, createdAt: iso(kit.now()), expiresAt: iso(kit.now() + 24 * HOURS), answer: null });
const refuse = (run: Run, kit: Kit, reason: string): Event => { kit.setNote('lastReason', reason); return { type: 'refused', attempt: run.attempt, reason, card: askCard(run, kit, reason) }; };

/** Shows each try on the board, then returns the value or stops with the checker's own reason. */
function settle<T>(kit: Kit, department: Department, received: string, r: Result<T>, describe: (v: T) => string): T {
  r.tries.forEach((t, i) => {
    const ok = r.value !== null && i === r.tries.length - 1;
    kit.handoff({ department, role: t.refusedBy === 'checker' ? 'checker' : 'maker', outcome: ok ? 'accepted' : t.refusedBy === 'error' ? 'error' : 'rejected', received, produced: ok ? describe(r.value as T) : '', reason: t.reason, uses: t.uses });
  });
  if (r.value === null) throw new Stuck(r.tries.at(-1)?.reason ?? 'No answer was accepted.');
  return r.value;
}
const problemOf = (run: Run) => { const p = run.problems.find((x) => x.id === run.chosenProblemId); if (!p) throw new Stuck('No problem was chosen.'); return p; };
const complaintsOf = (run: Run) => { const keys = new Set(problemOf(run).quotes.map((q) => q.issueKey)); return run.complaints.filter((c) => keys.has(c.issueKey)); };
const readable = (p: string) => /\.(html|js|json)$/.test(p) && !p.startsWith('shop/test/') && p !== 'shop/version.json';
async function sources(kit: Kit, commit: string): Promise<SourceFile[]> {
  const paths = (await kit.code.list(commit, 'shop')).filter(readable);
  return Promise.all(paths.map(async (path) => ({ path, content: (await kit.code.readFile(commit, path)) ?? '' })));
}
export async function digestsOf(files: Record<string, string>): Promise<Record<string, string>> {
  return Object.fromEntries(await Promise.all(Object.entries(files).map(async ([p, c]) => [p, await sha256(c)] as const)));
}
async function shopFiles(kit: Kit, commit: string): Promise<Record<string, string>> {
  const paths = (await kit.code.list(commit, 'shop')).filter((p) => !p.startsWith('shop/test/'));
  const all = await Promise.all(paths.map(async (p) => [p.slice(5), await kit.code.readFile(commit, p)] as const));
  if (all.some(([, c]) => c === null)) throw new Error('A shop file could not be read.');
  return Object.fromEntries(all) as Record<string, string>;
}
const hooksIn = (files: SourceFile[]) => [...new Set(files.flatMap((f) => [...f.content.matchAll(/data-testid(?:=["']|['"]\s*,\s*['"])([a-z][a-z0-9-]*)/g)].map((m) => m[1])))].sort();
const scenarioPath = (run: Run) => `proof/${run.id}/scenario.json`;
/** Everything the reviewer sees, and nothing else. */
async function reviewInputs(run: Run, kit: Kit) {
  const { proof } = evidence(run); const commit = run.commit!, base = asked(kit, 'testsCommit');
  const parts = await Promise.all(run.allowedFiles.map(async (p) => [p, await kit.code.readFile(base, p), await kit.code.readFile(commit, p)] as const));
  const diff = parts.filter(([, a, b]) => a !== b).map(([p, a, b]) => lineDiff(p, a ?? '', b ?? '')).join('\n');
  const proofText = JSON.stringify({ verdict: proof?.verdict, checks: proof?.checks });
  return { commit, requirements: run.requirements, diff, proof: proofText, inputsSha: await sha256(JSON.stringify([commit, run.requirements, diff, proofText])) };
}
/** The changed block of one file with three lines around it. Enough for a small change, and easy to check by eye. */
export function lineDiff(path: string, before: string, after: string): string {
  const a = before.split('\n'), b = after.split('\n'); let s = 0, e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const top = a.slice(Math.max(0, s - 3), s), tail = a.slice(a.length - e, a.length - e + 3);
  return [`--- a/${path}`, `+++ b/${path}`, `@@ line ${s + 1} @@`, ...top.map((l) => ` ${l}`), ...a.slice(s, a.length - e).map((l) => `-${l}`), ...b.slice(s, b.length - e).map((l) => `+${l}`), ...tail.map((l) => ` ${l}`)].join('\n');
}
const familyOf = (uses: ModelUse[]) => uses.at(-1) ?? { model: 'unknown', family: 'unknown' };

export async function perform(work: Work, run: Run, kit: Kit): Promise<Event | null> {
  switch (work) {
    case 'support': {
      const problems = settle(kit, 'support', `${run.complaints.length} customer requests`, await kit.departments.support(run.complaints, kit.ask), (p) => p.map((x) => x.title).join('; '));
      const card: DecisionCard = { id: kit.id(), runId: run.id, kind: 'choose', question: 'Which problem should we fix first?',
        choices: problems.map((p) => ({ id: p.id, label: p.title, detail: p.summary })), proofLine: wroteIn(new Set(problems.flatMap((p) => p.quotes.map((q) => q.issueKey))).size),
        ifNoAnswer: 'Nothing starts.', commit: null, videoUrl: null, createdAt: iso(kit.now()), expiresAt: iso(kit.now() + 72 * HOURS), answer: null };
      return { type: 'grouped', problems, card };
    }
    case 'product': {
      const problem = problemOf(run), spec = settle(kit, 'product', problem.title, await kit.departments.product(problem, complaintsOf(run), kit.ask), (s) => s.requirements.map((r) => `${r.id}: when ${r.when}, ${r.then}`).join('\n'));
      kit.setNote('spec', spec);
      const issueKey = run.issueKey ?? (await kit.atlassian.createIssue(`issue:${run.id}`, { title: spec.title, spec, complaints: complaintsOf(run) })).issueKey;
      return { type: 'specified', requirements: spec.requirements, issueKey };
    }
    case 'design': {
      const base = kit.note('base') ?? await kit.code.head(kit.mainBranch); kit.setNote('base', base);
      const spec = asked(kit, 'spec'), design = settle(kit, 'design', spec.title, await kit.departments.design(spec, await sources(kit, base), kit.ask), (d) => `${d.approach}\nFiles: ${d.allowedFiles.join(', ')}`);
      kit.setNote('design', design);
      return { type: 'designed', allowedFiles: design.allowedFiles };
    }
    case 'tests': {
      const base = asked(kit, 'base'), spec = asked(kit, 'spec'), branch = `durga/run-${run.number}-${run.id.slice(0, 8)}`;
      let text = kit.note('scenario');
      if (text === undefined) {
        // The test writer needs the page code and the hook map, not the HTML around them.
        const files = (await sources(kit, base)).filter((f) => !f.path.endsWith('.html'));
        const scenario: Scenario = settle(kit, 'quality', spec.title, await kit.departments.tests(spec, files, hooksIn(files), kit.ask), (s) => s.checks.map((c) => `${c.id}: ${c.kind}`).join('\n'));
        text = JSON.stringify(scenario, null, 2) + '\n'; kit.setNote('scenario', text);
      }
      const head = await kit.code.head(branch).catch((e) => { if (e?.status === 404) return null; throw e; });
      if (head === null) await kit.code.createBranch(branch, base);
      // After a crash the tests may already be saved. Only exactly these tests count.
      const saved = head && head !== base ? await kit.code.readFile(head, scenarioPath(run)) : null;
      const at = saved === text ? head! : await kit.code.commit(branch, head ?? base, `Tests for run ${run.number}, written before the fix`, [{ path: scenarioPath(run), content: text }]);
      kit.setNote('testsCommit', at);
      return { type: 'tested', testsSha: await sha256(text), branch };
    }
    case 'build':
      await kit.startJob('build', { repoUrl: kit.repoUrl, commit: asked(kit, 'testsCommit'), attempt: run.attempt, allowedFiles: run.allowedFiles, requirements: run.requirements,
        approach: asked(kit, 'design').approach, lastReason: run.attempt > 1 ? kit.note('lastReason') ?? null : null, scenario: JSON.parse(asked(kit, 'scenario')) });
      return null;
    case 'verify':
      await kit.startJob('verify', { repoUrl: kit.repoUrl, commit: run.commit!, beforeCommit: asked(kit, 'base'), scenarioPath: scenarioPath(run), testsSha: run.testsSha! });
      return null;
    case 'security': {
      const changes = await Promise.all(run.allowedFiles.map(async (path) => ({ path, content: await kit.code.readFile(run.commit!, path) })));
      const base = asked(kit, 'base'), old = new Set((await Promise.all(run.allowedFiles.map(async (path) => scan([{ path, content: await kit.code.readFile(base, path) }]).map((f) => `${f.rule} ${f.file}`)))).flat());
      const findings = scan(changes).filter((f) => !old.has(`${f.rule} ${f.file}`)).map((f) => ({ ...f, disputed: false }));
      kit.handoff({ department: 'security', role: 'checker', outcome: findings.length ? 'rejected' : 'accepted', received: `Commit ${run.commit!.slice(0, 7)}`, produced: findings.length ? '' : 'No unsafe code was found in the changed files.', reason: findings.map((f) => f.note).join(' ') || null, uses: [] });
      return { type: 'scanned', security: { commit: run.commit!, clear: findings.length === 0, findings } };
    }
    case 'send-back': return refuse(run, kit, problemWith(run) ?? 'This version was refused.');
    case 'review': {
      const input = await reviewInputs(run, kit), r = await kit.departments.review(input, kit.ask), v = settle(kit, 'release', `Commit ${input.commit.slice(0, 7)}, its diff and its proof`, r, (x) => `Verdict: ${x.verdict}`);
      const who = familyOf(r.tries.at(-1)?.uses ?? []), prevHash = run.reviews.at(-1)?.hash ?? '';
      const body = { commit: input.commit, verdict: v.verdict, inputsSha: v.inputsSha, defects: v.defects, requirements: v.requirements, prevHash, model: who.model, family: who.family };
      return { type: 'reviewed', review: { ...body, hash: await sha256(JSON.stringify(body)) } };
    }
    case 'ask-to-ship': {
      const { proof } = evidence(run), n = proof!.checks.length;
      return { type: 'gathered', card: { id: kit.id(), runId: run.id, kind: 'ship', question: `Ship "${run.title}"?`,
        choices: [{ id: 'ship', label: 'Ship it', detail: 'It goes live and the customers get a reply.' }, { id: 'hold', label: 'Hold', detail: 'Nothing ships. Everything is kept.' }],
        proofLine: `Praman passed ${n} ${n === 1 ? 'check' : 'checks'}. The old version failed the same test.`, ifNoAnswer: 'Nothing ships.', commit: run.commit, videoUrl: proof!.afterVideoUrl, createdAt: iso(kit.now()), expiresAt: iso(kit.now() + 24 * HOURS), answer: null } };
    }
    case 'merge': {
      const commit = run.commit!, done = run.branch!, previous = kit.note('going');
      // Asked again here, right before acting, against what is on the branch now.
      const gate = canShip(run, await kit.code.head(done), (await reviewInputs(run, kit)).inputsSha, new Date(kit.now()));
      if (!gate.allowed) throw new Stuck(`This cannot ship. ${gate.missing.join(' ')}`);
      const files = await shopFiles(kit, commit);
      kit.setNote('liveDigests', await digestsOf(files));
      const going = previous?.commit === commit ? previous : { commit, previousCommit: await kit.shop.live() };
      kit.setNote('going', going); // how to undo, written down before anything changes
      await kit.shop.save(commit, files);
      if (!kit.note('main')) kit.setNote('main', await kit.code.merge(asked(kit, 'pullRequestId'), `Run ${run.number}: ${run.title}`));
      await kit.shop.goLive(commit);
      return { type: 'live', release: { commit, previousCommit: going.previousCommit, liveAt: iso(kit.now()), undoneAt: null, undoReason: null } };
    }
    case 'reply': {
      const spec = asked(kit, 'spec');
      for (const complaint of complaintsOf(run)) {
        const r = settle(kit, 'support', complaint.issueKey, await kit.departments.reply({ complaint, spec, isLive: true }, kit.ask), (x) => x.text);
        await kit.atlassian.reply(`reply:${run.id}:${complaint.issueKey}`, { issueKey: complaint.issueKey, text: r.text });
      }
      return { type: 'replied' };
    }
    case 'plant': {
      const base = asked(kit, 'base'), commit = run.commit!, branch = run.branch!;
      const message = "Break it: the customer's bug is put back on purpose to test Quality";
      // After a crash the plant may already be committed. Reuse it instead of committing again.
      const planted = kit.note('planted');
      if (planted) return { type: 'planted', commit: planted };
      const head = await kit.code.head(branch);
      let made: string;
      if (head !== commit) {
        const already = await Promise.all(run.allowedFiles.map(async (p) => (await kit.code.readFile(head, p)) === (await kit.code.readFile(base, p))));
        if (!already.every(Boolean)) throw new Stuck('The branch changed before the bug could be planted.');
        made = head;
      } else {
        const diffs: FileChange[] = [];
        for (const path of run.allowedFiles) {
          const atBase = await kit.code.readFile(base, path), atCommit = await kit.code.readFile(commit, path);
          if (atBase !== atCommit) diffs.push({ path, content: atBase });
        }
        if (diffs.length === 0) throw new Stuck('This change has nothing to break.');
        made = await kit.code.commit(branch, commit, message, diffs);
      }
      kit.setNote('planted', made);
      kit.handoff({ department: 'quality', role: 'checker', outcome: 'accepted', received: `Commit ${commit.slice(0, 7)}`, produced: `A judge put the customer's bug back into commit ${made.slice(0, 7)} to test Quality.`, reason: null, uses: [] });
      return { type: 'planted', commit: made };
    }
    case 'release-bad': {
      const base = asked(kit, 'base'), approved = run.commit!, branch = `durga/bad-release-${run.number}`;
      const message = 'Bad release: shipped without Durga, on purpose, to test Operations';
      const saved = kit.note('bad');
      const files = await shopFiles(kit, approved);
      const diffs: FileChange[] = [];
      for (const path of run.allowedFiles) {
        const atBase = await kit.code.readFile(base, path), atApproved = await kit.code.readFile(approved, path);
        if (atBase !== atApproved) {
          if (atBase === null) delete files[path.slice(5)]; else files[path.slice(5)] = atBase;
          diffs.push({ path, content: atBase });
        }
      }
      let commit: string;
      if (saved) commit = saved.commit;
      else {
        let head: string | null;
        try { head = await kit.code.head(branch); } catch (e) { if ((e as { status?: number })?.status === 404) head = null; else throw e; }
        if (head === null) await kit.code.createBranch(branch, approved);
        commit = head === null || head === approved ? await kit.code.commit(branch, approved, message, diffs) : head;
        // The undo note is written before anything goes live.
        kit.setNote('bad', { commit, previous: approved });
      }
      if (!saved || (await kit.shop.live()) !== commit) {
        await kit.shop.save(commit, files);
        await kit.shop.goLive(commit);
      }
      return { type: 'released-bad', release: { commit, previousCommit: approved, liveAt: iso(kit.now()), undoneAt: null, undoReason: null } };
    }
    case 'watch': {
      const commit = run.commit!, digests = kit.note('liveDigests');
      // A free Worker may make 50 outside calls per wake-up. Reading every file again here as well as fetching it from the
      // live shop is over that, so the approved files are fingerprinted once and checked on the next wake-up.
      if (!digests) { kit.setNote('liveDigests', await digestsOf(await shopFiles(kit, commit))); throw new Error('Watching is getting ready: the approved files were fingerprinted.'); }
      const wrong = await kit.shop.check(commit, digests);
      const live = (await kit.shop.live()) ?? commit;
      kit.handoff({ department: 'operations', role: 'checker', outcome: wrong ? 'rejected' : 'accepted', received: `Live version ${live.slice(0, 7)}`, produced: wrong ? '' : 'Every page and file of the live shop matches the approved version.', reason: wrong, uses: [] });
      if (!wrong) return { type: 'healthy' };
      await kit.shop.undo(live);
      return { type: 'undone', reason: wrong };
    }
  }
}

/** A build result is only a suggestion. It is checked here, then saved by us. */
export async function takeBuild(run: Run, kit: Kit, result: any): Promise<Event> {
  const parent = asked(kit, 'testsCommit'), seconds = Number.isFinite(result?.seconds) ? result.seconds : 0;
  const say = (ok: boolean, reason: string | null, produced = '') => kit.handoff({ department: 'engineering', role: ok ? 'maker' : 'checker', outcome: ok ? 'accepted' : 'rejected', received: `Try ${run.attempt}${run.attempt > 1 ? `: ${kit.note('lastReason') ?? ''}` : ''}`, produced, reason, uses: [] });
  const changes = readChanges(result?.files);
  if (!changes) { const why = typeof result?.reason === 'string' ? result.reason.slice(0, 300) : 'The build sent nothing usable.'; say(false, why); return refuse(run, kit, `Engineering: ${why}`); }
  const before = new Map(await Promise.all(changes.filter((c) => run.allowedFiles.includes(c.path)).map(async (c) => [c.path, await kit.code.readFile(parent, c.path)] as const)));
  const bad = checkPatch(changes, run.allowedFiles, before);
  if (bad.length) { say(false, bad.join(' ')); return refuse(run, kit, `Engineering: ${bad.join(' ')}`); }
  const head = await kit.code.head(run.branch!);
  const same = head !== parent && head !== run.commit && (await Promise.all(changes.map(async (c) => (await kit.code.readFile(head, c.path)) === c.content))).every(Boolean);
  // A second try is built on the tests, so files the first try changed go back to how they were.
  const reset = run.commit ? (await Promise.all(run.allowedFiles.filter((p) => !changes.some((c) => c.path === p)).map(async (path) => ({ path, now: await kit.code.readFile(head, path), was: await kit.code.readFile(parent, path) })))).filter((f) => f.now !== f.was).map((f) => ({ path: f.path, content: f.was })) : [];
  const commit = same ? head : await kit.code.commit(run.branch!, head, `Run ${run.number}, try ${run.attempt}: ${run.title}`, [...changes, ...reset]);
  let url = run.pullRequestUrl;
  if (!url) {
    const pr = await kit.code.openPullRequest(`${run.issueKey ? `${run.issueKey}: ` : ''}${run.title}`, `Made by Durga, run ${run.number}.\n\n${run.requirements.map((r) => `- ${r.id}: when ${r.when}, ${r.then}`).join('\n')}`, run.branch!, kit.mainBranch);
    kit.setNote('pullRequestId', pr.id); url = pr.url;
  }
  say(true, null, `${typeof result.note === 'string' ? result.note.slice(0, 300) : 'Change ready.'} (${changes.length} ${changes.length === 1 ? 'file' : 'files'}, ${seconds} s)`);
  return { type: 'built', attempt: run.attempt, commit, pullRequestUrl: url };
}

const WORDS = new Set<Verdict>(['passed', 'failed', 'not_proven']);
export interface FilmUrls { before?: string | null; after?: string | null }
/** A proof counts only for exactly what was asked. Anything odd becomes "not proven". */
export async function takeProof(run: Run, kit: Kit, result: any, workshopUrl: string, films: FilmUrls = {}): Promise<Event> {
  const scenario: Scenario = JSON.parse(asked(kit, 'scenario')), got: any[] = Array.isArray(result?.checks) ? result.checks : [];
  const checks = scenario.checks.map((c) => {
    const g = got.filter((x) => x?.id === c.id), verdict: Verdict = g.length === 1 && WORDS.has(g[0].verdict) ? g[0].verdict : 'not_proven';
    const requirementIds = scenario.requirements.filter((r) => r.checks.includes(c.id)).map((r) => r.id);
    return { id: c.id, requirementIds, what: run.requirements.filter((r) => requirementIds.includes(r.id)).map((r) => r.then).join('; ') || c.id, verdict };
  });
  const asking = result?.commit === run.commit && result?.beforeCommit === asked(kit, 'base'), clean = asking && result.failedBefore === true && checks.every((c) => c.verdict === 'passed');
  const said: Verdict = WORDS.has(result?.verdict) ? result.verdict : 'not_proven', verdict: Verdict = said === 'passed' && !clean ? 'not_proven' : asking ? said : 'not_proven';
  const video = (value: unknown) => typeof value === 'string' && value !== '' ? value : null;
  // Film URLs come only from what /jobs/film stored for this job, never from the result body.
  const proof: Proof = { commit: run.commit!, attempt: run.attempt, verdict, checks, pramanVersion: String(result?.pramanVersion ?? ''), workshopUrl, buildSeconds: Number.isFinite(result?.seconds) ? result.seconds : 0, beforeVideoUrl: video(films.before), afterVideoUrl: video(films.after), provedAt: iso(kit.now()) };
  kit.handoff({ department: 'quality', role: 'checker', outcome: verdict === 'passed' ? 'accepted' : 'rejected', received: `Commit ${run.commit!.slice(0, 7)}`, produced: verdict === 'passed' ? `${checks.length} checks passed. The old version failed.` : '', reason: verdict === 'passed' ? null : `Praman says ${verdict === 'failed' ? 'failed' : 'not proven'}.`, uses: [] });
  // Showing the result on the pull request is a courtesy. If it fails, the proof still stands.
  await kit.code.setStatus(run.commit!, 'durga-proof', verdict === 'passed' ? 'SUCCESSFUL' : 'FAILED', 'Praman proof', verdict === 'passed' ? `${checks.length} checks passed` : verdict === 'failed' ? 'A check failed' : 'Not proven', workshopUrl)
    .catch((e) => console.error('The proof could not be shown on the pull request', (e as Error).message));
  return { type: 'proved', proof };
}
export { MAX_TRIES };

/** The choose card's count line, in plain English for one or many. */
export const wroteIn = (n: number): string => n === 1 ? '1 customer wrote in about this.' : `${n} customers wrote in about these.`;
