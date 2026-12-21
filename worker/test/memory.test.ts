import test from 'node:test';
import assert from 'node:assert/strict';
import { Memory, decisionsOf, type Sql, type SqlRow } from '../src/memory.ts';
import type { MemoryEntry } from '../../contracts/api.ts';
import type { Run } from '../../contracts/types.ts';

class FakeSql implements Sql {
  rows: SqlRow[] = [];
  private rowid = 0;
  exec(sql: string, ...args: (string | number | null)[]) {
    if (sql.startsWith('CREATE')) return { toArray: () => [] };
    if (sql.startsWith('INSERT INTO memory')) {
      const cols = ['id', 'run_id', 'kind', 'title', 'body', 'at', 'department', 'links'];
      this.rows.push({ ...Object.fromEntries(cols.map((c, i) => [c, args[i]])), rowid: ++this.rowid });
      return { toArray: () => [] };
    }
    if (sql.startsWith('SELECT id FROM memory WHERE')) {
      const [runId, kind, title] = args;
      return { toArray: () => this.rows.filter((r) => r.run_id === runId && r.kind === kind && r.title === title).map((r) => ({ id: r.id })) };
    }
    if (sql.startsWith('SELECT * FROM memory')) {
      const sorted = [...this.rows].sort((a, b) => String(a.at) < String(b.at) ? 1 : String(a.at) > String(b.at) ? -1 : Number(a.rowid) < Number(b.rowid) ? 1 : -1);
      return { toArray: () => sorted.slice(0, 100) };
    }
    throw new Error(`unexpected sql: ${sql}`);
  }
}

const entry = (o: Partial<MemoryEntry> & { id: string }): MemoryEntry => ({ kind: 'decision', title: 't', body: 'b', at: '2026-12-20T09:00:00.000Z', runId: 'r1', department: 'product', links: [], ...o });

test('add stores an entry and list returns newest first', () => {
  const db = new FakeSql(), m = new Memory(db);
  m.add(entry({ id: 'a', title: 'older', at: '2026-12-20T09:00:00.000Z' }));
  m.add(entry({ id: 'b', title: 'newer', at: '2026-12-20T09:10:00.000Z' }));
  const list = m.list();
  assert.deepEqual(list.map((e) => e.title), ['newer', 'older']);
});

test('the same run, kind and title is stored once', () => {
  const db = new FakeSql(), m = new Memory(db);
  const e = entry({ id: 'a', title: 'A decision', at: '2026-12-20T09:00:00.000Z' });
  m.add(e); m.add({ ...e, id: 'a2' });
  assert.equal(m.list().length, 1);
});

test('list keeps at most 100 entries', () => {
  const db = new FakeSql(), m = new Memory(db);
  for (let i = 0; i < 105; i++) m.add(entry({ id: `e${i}`, title: `t${i}`, at: new Date(Date.UTC(2026, 11, 20, 9, 0, i)).toISOString() }));
  assert.equal(m.list().length, 100);
});

test('relevant ranks entries by shared words, no AI', () => {
  const db = new FakeSql(), m = new Memory(db);
  m.add(entry({ id: 'a', title: 'red apple', body: 'a red apple', at: '2026-12-20T09:02:00.000Z' }));
  m.add(entry({ id: 'b', title: 'green apple', body: 'a green apple', at: '2026-12-20T09:01:00.000Z' }));
  m.add(entry({ id: 'c', title: 'red car', body: 'a red car', at: '2026-12-20T09:00:00.000Z' }));
  assert.deepEqual(m.relevant('red apple', 2).map((e) => e.title), ['red apple', 'green apple']);
  assert.deepEqual(m.relevant('apple', 1).map((e) => e.title), ['red apple']);
  assert.deepEqual(m.relevant('nothing matches', 5), []);
});

test('decisionsOf reads the chosen problem, the plan and a rejected try straight from the run', () => {
  const run: Run = {
    id: 'r1', installationId: 'i', number: 1, title: 'Run 1', stage: 'done', status: 'done', attempt: 2,
    issueKey: null, startedBy: 'u1', startedAt: '2026-12-20T09:00:00.000Z', updatedAt: '2026-12-20T09:30:00.000Z',
    complaints: [{ issueKey: 'S-1', summary: 's', text: 't', reporterAccountId: 'c', url: 'u' }],
    problems: [{ id: 'p1', title: 'Codes refused', summary: 'summary here', quotes: [] }],
    chosenProblemId: 'p1',
    requirements: [{ id: 'R1', when: 'a code is entered', then: 'it works' }],
    allowedFiles: [], testsSha: null, branch: null, commit: null, pullRequestUrl: null,
    handoffs: [], proofs: [{ commit: 'a'.repeat(40), attempt: 1, verdict: 'failed', checks: [{ id: 'c1', requirementIds: ['R1'], what: 'a code works', verdict: 'failed' }], pramanVersion: 'v', workshopUrl: 'u', buildSeconds: 30, beforeVideoUrl: null, afterVideoUrl: null, provedAt: '2026-12-20T09:10:00.000Z' }],
    reviews: [], security: [],
    cards: [{ id: 'k1', runId: 'r1', kind: 'choose', question: 'q', choices: [{ id: 'p1', label: 'Codes refused', detail: '' }], proofLine: '', ifNoAnswer: '', commit: null, videoUrl: null, createdAt: '2026-12-20T09:00:00.000Z', expiresAt: '2026-12-25T00:00:00Z', answer: { choiceId: 'p1', accountId: 'u1', at: '2026-12-20T09:05:00.000Z' } }],
    releases: [], links: [], recorded: false, blockedReason: null,
  };
  const decisions = decisionsOf(run);
  assert.deepEqual(decisions.map((d) => d.title), ['Chose "Codes refused"', 'The plan', 'Try 1 was rejected']);
  assert.equal(decisions[0].body, 'summary here');
  assert.equal(decisions[1].body, 'R1: when a code is entered, it works');
  assert.equal(decisions[2].department, 'quality');
  assert.ok(decisions.every((d) => d.runId === 'r1' && d.kind === 'decision'));
});

test('a run with two rejected tries keeps both in memory', () => {
  const failed = (attempt: number) => ({ commit: 'a'.repeat(40), attempt, verdict: 'failed' as const, checks: [{ id: `c${attempt}`, requirementIds: ['R1'], what: `check ${attempt}`, verdict: 'failed' as const }], pramanVersion: 'v', workshopUrl: 'u', buildSeconds: 30, beforeVideoUrl: null, afterVideoUrl: null, provedAt: `2026-12-20T09:1${attempt}:00.000Z` });
  const run: Run = { id: 'r2', installationId: 'i', number: 2, title: 'Run 2', stage: 'code', status: 'running', attempt: 2, issueKey: null, startedBy: 'u1', startedAt: '', updatedAt: '', complaints: [], problems: [], chosenProblemId: null, requirements: [], allowedFiles: [], testsSha: null, branch: null, commit: null, pullRequestUrl: null, handoffs: [], proofs: [failed(1), failed(2)], reviews: [], security: [], cards: [], releases: [], links: [], recorded: false, blockedReason: null };
  const decisions = decisionsOf(run);
  assert.deepEqual(decisions.map((d) => d.title), ['Try 1 was rejected', 'Try 2 was rejected']);
  const db = new FakeSql(), m = new Memory(db);
  for (const d of decisions) m.add(d);
  assert.deepEqual(m.list().map((e) => e.title).sort(), ['Try 1 was rejected', 'Try 2 was rejected']);
});

test('a run with nothing chosen and no requirements gives no decisions', () => {
  const run: Run = { id: 'r2', installationId: 'i', number: 2, title: 'Run 2', stage: 'intake', status: 'running', attempt: 1, issueKey: null, startedBy: 'u1', startedAt: '', updatedAt: '', complaints: [], problems: [], chosenProblemId: null, requirements: [], allowedFiles: [], testsSha: null, branch: null, commit: null, pullRequestUrl: null, handoffs: [], proofs: [], reviews: [], security: [], cards: [], releases: [], links: [], recorded: false, blockedReason: null };
  assert.deepEqual(decisionsOf(run), []);
});
