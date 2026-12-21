// Durga's memory: decisions and lessons over a tiny SQL interface. No AI anywhere in here.
// The same run, kind and title is stored once, so a step that runs twice does not repeat itself.
import type { MemoryEntry } from '../../contracts/api.ts';
import type { Department, Link, Proof, Run } from '../../contracts/types.ts';

export type SqlRow = Record<string, string | number | null>;
export interface Sql {
  exec(sql: string, ...args: (string | number | null)[]): { toArray(): SqlRow[] };
}

const words = (text: string): Set<string> => new Set(String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
const shared = (a: Set<string>, b: Set<string>): number => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };

function rejectedReason(proof: Proof): string {
  if (proof.verdict === 'not_proven') return 'The proof was not proven.';
  const bad = proof.checks.filter((c) => c.verdict !== 'passed').map((c) => c.what);
  return bad.length ? `The proof failed: ${bad.join('; ')}.` : 'The proof failed.';
}

export class Memory {
  private readonly db: Sql;

  constructor(db: Sql) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS memory (
      id TEXT PRIMARY KEY, run_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
      body TEXT NOT NULL, at TEXT NOT NULL, department TEXT NOT NULL, links TEXT NOT NULL)`);
  }

  add(entry: MemoryEntry): void {
    const seen = this.db.exec('SELECT id FROM memory WHERE run_id = ? AND kind = ? AND title = ? LIMIT 1', entry.runId, entry.kind, entry.title).toArray();
    if (seen.length) return;
    this.db.exec('INSERT INTO memory (id, run_id, kind, title, body, at, department, links) VALUES (?,?,?,?,?,?,?,?)',
      entry.id, entry.runId, entry.kind, entry.title, entry.body, entry.at, entry.department, JSON.stringify(entry.links));
  }

  list(): MemoryEntry[] {
    return this.read('SELECT * FROM memory ORDER BY at DESC, rowid DESC LIMIT 100');
  }

  /** The n entries that share the most words with `text`, best first. No model, just word overlap. */
  relevant(text: string, n: number): MemoryEntry[] {
    const want = words(text);
    if (!want.size) return [];
    return this.list()
      .map((e) => ({ e, score: shared(want, words(`${e.title} ${e.body}`)) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (a.e.at < b.e.at ? 1 : a.e.at > b.e.at ? -1 : 0))
      .slice(0, n)
      .map((x) => x.e);
  }

  private read(sql: string): MemoryEntry[] {
    return this.db.exec(sql).toArray().map((r) => this.toEntry(r));
  }

  private toEntry(r: SqlRow): MemoryEntry {
    let links: Link[] = [];
    try { links = JSON.parse(String(r.links ?? '[]')) as Link[]; } catch { links = []; }
    return {
      id: String(r.id),
      kind: r.kind === 'lesson' ? 'lesson' : 'decision',
      title: String(r.title),
      body: String(r.body),
      at: String(r.at),
      runId: String(r.run_id),
      department: String(r.department) as Department,
      links,
    };
  }
}

/** Decisions read straight from a run: the chosen problem, the plan, and each refused try. */
export function decisionsOf(run: Run): MemoryEntry[] {
  const out: MemoryEntry[] = [];
  const choose = run.cards.find((c) => c.kind === 'choose' && c.answer);
  const when = choose?.answer?.at ?? run.startedAt;
  const chosen = run.problems.find((p) => p.id === run.chosenProblemId);
  if (chosen) {
    out.push({ id: `${run.id}:chosen`, kind: 'decision', title: `Chose "${chosen.title}"`, body: chosen.summary, at: when, runId: run.id, department: 'product', links: [] });
  }
  if (run.requirements.length) {
    out.push({ id: `${run.id}:plan`, kind: 'decision', title: 'The plan', body: run.requirements.map((r) => `${r.id}: when ${r.when}, ${r.then}`).join(' '), at: when, runId: run.id, department: 'product', links: [] });
  }
  for (const proof of run.proofs) {
    if (proof.verdict === 'passed') continue;
    out.push({ id: `${run.id}:rejected:${proof.attempt}`, kind: 'decision', title: `Try ${proof.attempt} was rejected`, body: rejectedReason(proof), at: proof.provedAt, runId: run.id, department: 'quality', links: [] });
  }
  return out;
}
