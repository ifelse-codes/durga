// The models here are stand-ins that return fixed answers. The shop, engine, checks and gate are the real ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { apply, newRun, todo, type Event } from '../src/engine.ts';
import { lineDiff, perform, wroteIn, Stuck, takeBuild, takeProof, type Kit } from '../src/steps.ts';
import type { Run } from '../../contracts/types.ts';

const ROOT = new URL('../../shop/', import.meta.url), P = 'shop/js/discount.js', OTHER = 'shop/js/search.js';
const SHOP = new Map(readdirSync(ROOT, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const f = `${e.parentPath.replace(/\/?$/, '/')}${e.name}`; return [`shop/${f.slice(ROOT.pathname.length)}`, readFileSync(f, 'utf8')] as const; }));
const use = { model: 'm', family: 'glm', inputTokens: 1, outputTokens: 1, costUsd: 0 };
const yes = <T>(value: T) => ({ value, tries: [{ made: '', reason: null, refusedBy: null, uses: [use] }] });
const FIXED = SHOP.get(P)!.replace("String(code ?? '')", "String(code ?? '').trim().toUpperCase()");
const good = { files: [{ path: P, content: FIXED }], note: 'Codes ignore case.', seconds: 3 };

/** A tiny Git server: enough to behave like the real one, including refusing a stale parent. */
function world() {
  const commits = new Map<string, Map<string, string>>(), branches = new Map<string, string>(), log: string[] = []; let n = 0;
  const add = (files: Map<string, string>) => { const h = createHash('sha1').update(`${n++}`).digest('hex'); commits.set(h, files); return h; };
  branches.set('shop/one', add(new Map(SHOP)));
  const at = (c: string) => { const f = commits.get(c); if (!f) throw new Error('no commit'); return f; };
  const code: Kit['code'] = {
    head: async (b) => { const h = branches.get(b); if (!h) throw Object.assign(new Error('404'), { status: 404 }); return h; },
    createBranch: async (b, c) => { if (branches.has(b)) throw new Error('exists'); branches.set(b, c); log.push('branch'); },
    list: async (c, folder) => [...at(c).keys()].filter((p) => p.startsWith(`${folder}/`)), readFile: async (c, p) => at(c).get(p) ?? null,
    commit: async (b, parent, _m, changes) => { if (branches.get(b) !== parent) throw new Error('stale parent'); const f = new Map(at(parent)); for (const c of changes) c.content === null ? f.delete(c.path) : f.set(c.path, c.content); const h = add(f); branches.set(b, h); log.push('commit'); return h; },
    openPullRequest: async () => { log.push('pr'); return { id: 7, url: 'https://pr/7' }; }, merge: async () => { log.push('merge'); return 'f'.repeat(40); }, setStatus: async (_c, _k, s) => { log.push(`status ${s}`); },
  };
  const shop = { live: 'e'.repeat(40) as string | null, previous: null as string | null, saved: new Map<string, Record<string, string>>(), wrong: null as string | null }, notes = new Map<string, unknown>(), jobs: [string, any][] = [], board: any[] = [], replies = new Map<string, string>(); let id = 0;
  const kit: Kit = {
    code, repoUrl: 'https://bitbucket.org/idurga/shop', mainBranch: 'shop/one', ask: async () => { throw new Error('unused'); },
    note: (k) => notes.get(k) as any, setNote: (k, v) => { notes.set(k, structuredClone(v)); }, startJob: async (k, s) => { jobs.push([k, s]); }, handoff: (h) => { board.push(h); }, id: () => `id${id++}`, now: () => Date.UTC(2026, 11, 21, 9),
    atlassian: { createIssue: async () => { log.push('issue'); return { issueKey: 'D-1', url: 'u' }; }, reply: async (k, o) => { replies.set(k, `${o.issueKey}: ${o.text}`); } },
    shop: { live: async () => shop.live, save: async (c, f) => { shop.saved.set(c, f); log.push('save'); }, goLive: async (c) => { if (!shop.saved.has(c)) throw new Error('not saved'); const previous = shop.live; shop.live = c; shop.previous = previous; log.push('live'); return { previous }; }, check: async () => shop.wrong, undo: async (c) => { if (shop.live !== c) throw new Error('not live'); shop.live = shop.previous; shop.previous = null; log.push('undo'); } },
    departments: {
      support: async () => yes([{ id: 'p1', title: 'Codes refused', summary: 's', quotes: [{ issueKey: 'S-1', text: 'my code' }] }]), product: async () => yes({ title: 'Accept codes', summary: 's', requirements: [{ id: 'R1', when: 'a shopper enters fern10', then: 'the basket shows 10% off' }], notDoing: [] }),
      design: async () => yes({ approach: 'Tidy the code first', why: 'w', rejected: [], allowedFiles: [P] }),
      tests: async (_s, _f, hooks) => { assert.ok(hooks.includes('discount-input') && hooks.includes('line-increase'), hooks.join()); return yes({ title: 't', change: 'c', steps: [], checks: [{ id: 'c1', selector: 's', kind: 'visible', equals: true }], requirements: [{ id: 'R1', text: 't', checks: ['c1'] }], regressionCheck: 'c1' }); },
      review: async (i) => { assert.match(i.diff, /^\+.*toUpperCase/m); return yes({ verdict: 'ACCEPT', defects: [], requirements: [{ id: 'R1', state: 'SHIPPED' }], inputsSha: i.inputsSha }); },
      reply: async ({ complaint }) => yes({ text: `Fixed, ${complaint.reporterAccountId}` }), helpPage: async () => { throw new Error('unused'); }, lesson: async () => { throw new Error('unused'); },
    },
  };
  return { kit, log, jobs, board, replies, shop, branches, commits, notes };
}
const start = () => newRun({ id: 'abcdef12-0000', installationId: 'i', number: 1, startedBy: 'u', issueKey: null, now: '2026-12-21T08:00:00Z', complaints: [1, 2].map((n) => ({ issueKey: `S-${n}`, summary: '', text: 'my code', reporterAccountId: `c${n}`, url: '' })) });
const proofOf = (run: Run, w: ReturnType<typeof world>, o = {}) => ({ commit: run.commit, beforeCommit: w.notes.get('base'), verdict: 'passed', failedBefore: true, checks: [{ id: 'c1', verdict: 'passed' }], seconds: 9, pramanVersion: 'v', ...o });
/** Moves the run on until a person is needed or it ends. `until` stops earlier. */
async function drive(run: Run, w: ReturnType<typeof world>, o: { build?: any; proof?: object; until?: string } = {}) {
  const now = '2026-12-21T09:00:00Z';
  for (let i = 0; i < 40; i++) {
    const work = todo(run)[0]; if (!work || work === o.until) return run;
    const e: Event | null = await perform(work, run, w.kit);
    run = apply(run, e ?? (work === 'build' ? await takeBuild(run, w.kit, o.build ?? good) : await takeProof(run, w.kit, proofOf(run, w, o.proof), 'https://run', (o as any).films)), now);
  }
  throw new Error('The run never settled.');
}
const swipe = (run: Run, choiceId: string) => { const c = run.cards.at(-1)!; return apply(run, { type: 'answered', cardId: c.id, choiceId, commit: c.commit, accountId: 'u' }, '2026-12-21T09:00:00Z'); };
const toShip = async (w: ReturnType<typeof world>, o = {}) => drive(swipe(await drive(start(), w), 'p1'), w, o);

test('complaint to reply, with two swipes', async () => {
  const w = world(); let r = await toShip(w); assert.equal(r.cards.at(-1)!.kind, 'ship'); assert.ok(!w.log.includes('merge') && !w.log.includes('live'));
  r = await drive(swipe(r, 'ship'), w); assert.equal(r.status, 'done'); assert.equal(w.shop.live, r.commit); assert.equal(r.releases[0].previousCommit, 'e'.repeat(40));
  assert.deepEqual(w.log, ['issue', 'branch', 'commit', 'commit', 'pr', 'status SUCCESSFUL', 'save', 'merge', 'live']);
  assert.deepEqual([...w.replies.values()], ['S-1: Fixed, c1'], 'only the customer with this problem gets a reply');
  assert.match(w.shop.saved.get(r.commit!)!['js/discount.js'], /toUpperCase/); assert.ok(!Object.keys(w.shop.saved.get(r.commit!)!).some((p) => p.startsWith('test/')));
  assert.deepEqual(w.jobs.map(([k]) => k), ['build', 'verify']); assert.deepEqual([...new Set(w.board.map((h) => h.department))].sort(), ['design', 'engineering', 'operations', 'product', 'quality', 'release', 'security', 'support']);
});
test('a step that ran twice after a crash changes nothing twice', async () => {
  const w = world(); let r = swipe(await drive(start(), w), 'p1'); r = await drive(r, w, { until: 'tests' });
  await perform('tests', r, w.kit); const e = await perform('tests', r, w.kit); assert.equal(w.log.filter((x) => x === 'commit').length, 1); r = apply(r, e!, '2026-12-21T09:00:00Z');
  await perform('build', r, w.kit); await takeBuild(r, w.kit, good); const again = await takeBuild(r, w.kit, good); assert.equal(w.log.filter((x) => x === 'commit').length, 2);
  r = swipe(await drive(apply(r, again, '2026-12-21T09:00:00Z'), w), 'ship'); await perform('merge', r, w.kit); const live: any = await perform('merge', r, w.kit);
  assert.equal(w.log.filter((x) => x === 'merge').length, 1); assert.equal(live.release.previousCommit, 'e'.repeat(40), 'undo still points at the old version');
});
test('a new commit after the yes blocks the merge', async () => {
  const w = world(), r = swipe(await toShip(w), 'ship'); await w.kit.code.commit(r.branch!, r.commit!, 'sneaky', [{ path: OTHER, content: 'x' }]);
  await assert.rejects(perform('merge', r, w.kit), (e: Error) => e instanceof Stuck && /cannot ship/.test(e.message)); assert.ok(!w.log.includes('merge') && !w.log.includes('live'));
});
test('a build may not touch other files, the tests, or add unsafe code', async () => {
  for (const files of [[{ path: OTHER, content: 'x' }], [{ path: 'proof/abcdef12-0000/scenario.json', content: '{}' }], [], 'no', null]) {
    const w = world(); let r = swipe(await drive(start(), w), 'p1'); r = await drive(r, w, { until: 'build' }); const e = await takeBuild(r, w.kit, { files }); assert.equal(e.type, 'refused'); assert.equal(w.log.filter((x) => x === 'commit').length, 1);
  }
  const w = world(), r = await toShip(w, { build: { ...good, files: [{ path: P, content: `${FIXED}\neval('1')` }] } }); assert.equal(r.status, 'waiting'); assert.equal(r.cards.at(-1)!.kind, 'ask'); assert.ok(r.security.every((s) => !s.clear));
});
test('proofs that do not match are never a pass', async () => {
  for (const proof of [{ commit: 'a'.repeat(40) }, { beforeCommit: 'a'.repeat(40) }, { failedBefore: false }, { checks: [] }, { checks: [{ id: 'c1', verdict: 'failed' }] }, { checks: [{ id: 'c1', verdict: 'passed' }, { id: 'c1', verdict: 'failed' }] }, { verdict: 'PASSED' }, { verdict: null }]) {
    const r = await toShip(world(), { proof }); assert.equal(r.cards.at(-1)!.kind, 'ask', JSON.stringify(proof)); assert.ok(r.proofs.every((p) => p.verdict !== 'passed'));
  }
});
test('proof video URLs come only from stored films, never the result body', async () => {
  const evil = { beforeVideoUrl: 'https://evil.example/before', afterVideoUrl: 'https://evil.example/after' };
  const noFilms = await toShip(world(), { proof: evil }); const none = noFilms.proofs.at(-1)!;
  assert.equal(none.beforeVideoUrl, null); assert.equal(none.afterVideoUrl, null);
  const stored = await toShip(world(), { proof: evil, films: { before: 'https://loom.example/before', after: 'https://loom.example/after' } } as any);
  const proof = stored.proofs.at(-1)!;
  assert.equal(proof.beforeVideoUrl, 'https://loom.example/before'); assert.equal(proof.afterVideoUrl, 'https://loom.example/after');
});
test('the second try hears the reason and undoes what the first one changed', async () => {
  const w = world(); w.kit.departments.design = async () => yes({ approach: 'a', why: 'w', rejected: [], allowedFiles: [P, OTHER] });
  let r = swipe(await drive(start(), w), 'p1'); r = await drive(r, w, { until: 'build' });
  r = apply(r, await takeBuild(r, w.kit, { files: [{ path: OTHER, content: 'export const broken = 1;' }] }), '2026-12-21T09:00:00Z'); r = await drive(r, w, { until: 'build', proof: { verdict: 'failed', checks: [{ id: 'c1', verdict: 'failed' }] } });
  assert.equal(r.attempt, 2); r = await drive(r, w); assert.match(w.jobs.filter(([k]) => k === 'build').at(-1)![1].lastReason, /proof is failed/);
  assert.equal(await w.kit.code.readFile(r.commit!, OTHER), SHOP.get(OTHER)); assert.equal(r.cards.at(-1)!.kind, 'ship');
});
test('a bad live shop is reported for undo', async () => { const w = world(); let r = swipe(await toShip(w), 'ship'); w.shop.wrong = 'The basket page is missing.'; r = await drive(r, w); assert.equal(r.status, 'undone'); assert.equal(w.shop.live, 'e'.repeat(40)); assert.match(r.releases[0].undoReason!, /missing/); });
test('a department with no accepted answer stops with its reason', async () => {
  const w = world(); w.kit.departments.support = async () => ({ value: null, tries: [{ made: '', reason: 'A quote is not real.', refusedBy: 'code', uses: [] }] });
  await assert.rejects(perform('support', start(), w.kit), (e: Error) => e instanceof Stuck && e.message === 'A quote is not real.'); assert.equal(w.board[0].outcome, 'rejected');
});
test('Break it plants the base content of only the allowed files that differ', async () => {
  const w = world(); w.kit.departments.design = async () => yes({ approach: 'a', why: 'w', rejected: [], allowedFiles: [P, OTHER] });
  const r = await toShip(w), base = w.branches.get('shop/one')!, approved = r.commit!;
  const broken = apply(r, { type: 'break-asked', accountId: 'u' }, '2026-12-21T09:00:00Z');
  let changes: any = null; const realCommit = w.kit.code.commit;
  w.kit.code.commit = async (b, p, m, ch) => {
    if (m.startsWith('Break it:')) { assert.equal(p, approved); assert.equal(m, "Break it: the customer's bug is put back on purpose to test Quality"); changes = ch; }
    return realCommit(b, p, m, ch);
  };
  const e = await perform('plant', broken, w.kit);
  assert.equal(e?.type, 'planted'); const made = (e as any).commit as string;
  assert.match(made, /^[0-9a-f]{40}$/); assert.notEqual(made, approved);
  assert.deepEqual(changes.map((c: any) => c.path), [P], 'an allowed file that did not change is left alone');
  assert.ok(changes.every((c: any) => c.content !== null));
  assert.equal(await w.kit.code.readFile(made, P), SHOP.get(P));
  assert.equal(await w.kit.code.readFile(made, OTHER), SHOP.get(OTHER));
  const planted = apply(broken, e!, '2026-12-21T09:00:00Z');
  assert.equal(planted.commit, made); assert.equal(planted.stage, 'prove'); assert.equal(planted.judge!.breakIt!.commit, made);
  assert.match(w.board.at(-1).produced, new RegExp(`A judge put the customer's bug back into commit ${made.slice(0, 7)} to test Quality\\.`));
  const commits = w.log.filter((x) => x === 'commit').length;
  const again = await perform('plant', broken, w.kit); assert.deepEqual(again, e);
  w.notes.delete('planted');
  const afterCrash = await perform('plant', broken, w.kit); assert.deepEqual(afterCrash, e);
  assert.equal(w.log.filter((x) => x === 'commit').length, commits, 'reusing the planted commit does not commit twice');
});

test('Break it refuses a change that did not touch any allowed file', async () => {
  const w = world(), r = await toShip(w);
  const broken = { ...apply(r, { type: 'break-asked', accountId: 'u' }, '2026-12-21T09:00:00Z'), allowedFiles: [OTHER] };
  await assert.rejects(perform('plant', broken, w.kit), (e: Error) => e instanceof Stuck && e.message === 'This change has nothing to break.');
});

test('Bad release writes the undo note before going live, and watch undoes the live version', async () => {
  const w = world();
  let r = swipe(await toShip(w), 'ship'); r = await drive(r, w);
  assert.equal(r.status, 'done'); const approved = r.commit!;
  const bad = apply(r, { type: 'bad-asked', accountId: 'u' }, '2026-12-21T09:00:00Z');
  assert.deepEqual(todo(bad), ['release-bad']);
  let noteAtGoLive: unknown = undefined; const realGoLive = w.kit.shop.goLive;
  w.kit.shop.goLive = async (c) => { noteAtGoLive = structuredClone(w.notes.get('bad')); return realGoLive(c); };
  let undoArg: string | null = null; const realUndo = w.kit.shop.undo;
  w.kit.shop.undo = async (c) => { undoArg = c; return realUndo(c); };
  const logAt = w.log.length;
  const e = await perform('release-bad', bad, w.kit);
  assert.equal(e?.type, 'released-bad'); const rel = (e as any).release;
  assert.notEqual(rel.commit, approved);
  assert.deepEqual(noteAtGoLive, { commit: rel.commit, previous: approved });
  assert.equal(w.branches.get('durga/bad-release-1'), rel.commit);
  assert.equal(await w.kit.code.readFile(rel.commit, P), SHOP.get(P));
  assert.equal(await w.kit.code.readFile(rel.commit, OTHER), SHOP.get(OTHER));
  assert.ok(!w.log.slice(logAt).includes('merge'), 'the bad release branch is never merged');
  const liveRun = apply(bad, e!, '2026-12-21T09:00:00Z');
  assert.equal(liveRun.judge!.badRelease!.commit, rel.commit); assert.deepEqual(todo(liveRun), ['watch']);
  const badAgain = await perform('release-bad', bad, w.kit); assert.deepEqual(badAgain, e);
  assert.equal(w.log.slice(logAt).filter((x) => x === 'live').length, 1, 'a retry does not go live twice');
  w.shop.wrong = 'The discount page is broken.';
  const undone = await perform('watch', liveRun, w.kit);
  assert.deepEqual(undone, { type: 'undone', reason: 'The discount page is broken.' });
  assert.equal(undoArg, rel.commit, 'watch undoes what is live now, not run.commit');
  const after = apply(liveRun, undone!, '2026-12-21T09:00:00Z');
  assert.equal(after.status, 'done'); assert.equal(after.stage, 'done');
  assert.equal(w.shop.live, approved); assert.ok(after.releases.at(-1)!.undoneAt); assert.equal(after.releases[0]!.undoneAt, null);
  // A run that went live before fingerprints existed: the first wake-up only fingerprints, the next one checks.
  w.shop.wrong = null; w.notes.delete('liveDigests');
  await assert.rejects(perform('watch', liveRun, w.kit), /getting ready/);
  assert.ok(Object.keys(w.notes.get('liveDigests') as object).length > 0);
  assert.deepEqual(await perform('watch', liveRun, w.kit), { type: 'healthy' });
});

test('a diff shows only the changed block', () => assert.equal(lineDiff('a', '1\n2\n3\n4\n5\n6', '1\n2\n3\nX\n5\n6'), '--- a/a\n+++ b/a\n@@ line 4 @@\n 1\n 2\n 3\n-4\n+X\n 5\n 6'));

test('the choose card counts customers in plain English', () => {
  assert.equal(wroteIn(1), '1 customer wrote in about this.');
  assert.equal(wroteIn(3), '3 customers wrote in about these.');
});
