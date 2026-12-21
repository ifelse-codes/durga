// What one run cost. Pure: it adds up numbers that are already in the run, and reports 0 where there is nothing to add.
import type { CostRow } from '../../contracts/api.ts';
import type { Run } from '../../contracts/types.ts';

const round6 = (n: number): number => Math.round(n * 1_000_000) / 1_000_000;

export function costOf(run: Run): CostRow {
  let inputTokens = 0;
  let outputTokens = 0;
  let aiUsd = 0;
  for (const h of run.handoffs) {
    if (!h.use) continue;
    inputTokens += h.use.inputTokens;
    outputTokens += h.use.outputTokens;
    aiUsd += h.use.costUsd;
  }
  let seconds = 0;
  for (const p of run.proofs) seconds += p.buildSeconds;
  return {
    runId: run.id,
    number: run.number,
    title: run.title,
    aiUsd: round6(aiUsd),
    buildMinutes: round6(seconds / 60),
    inputTokens,
    outputTokens,
    at: run.updatedAt,
  };
}

export function costsOf(runs: Run[]): CostRow[] {
  return runs.map(costOf);
}
