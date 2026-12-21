import test from 'node:test';
import assert from 'node:assert/strict';
import { costOf, costsOf } from '../src/costs.ts';
import type { Run } from '../../contracts/types.ts';

const base = (): Run => ({
  id: 'r1', installationId: 'i', number: 1, title: 'Run 1', stage: 'done', status: 'done', attempt: 1,
  issueKey: null, startedBy: 'u1', startedAt: '2026-12-20T09:00:00.000Z', updatedAt: '2026-12-20T09:30:00.000Z',
  complaints: [], problems: [], chosenProblemId: null, requirements: [], allowedFiles: [], testsSha: null,
  branch: null, commit: null, pullRequestUrl: null, handoffs: [], proofs: [], reviews: [], security: [],
  cards: [], releases: [], links: [], recorded: false, blockedReason: null,
});

test('costOf adds up token and money use, and build and proof seconds', () => {
  const run: Run = {
    ...base(),
    handoffs: [
      { id: 'h1', runId: 'r1', department: 'product', role: 'maker', startedAt: '', endedAt: null, outcome: 'accepted', received: '', produced: '', reason: null, links: [], use: { model: 'm', family: 'f', inputTokens: 10, outputTokens: 5, costUsd: 0.1 } },
      { id: 'h2', runId: 'r1', department: 'quality', role: 'checker', startedAt: '', endedAt: null, outcome: 'accepted', received: '', produced: '', reason: null, links: [], use: { model: 'm', family: 'f', inputTokens: 20, outputTokens: 8, costUsd: 0.25 } },
      { id: 'h3', runId: 'r1', department: 'security', role: 'checker', startedAt: '', endedAt: null, outcome: 'accepted', received: '', produced: '', reason: null, links: [], use: null },
    ],
    proofs: [{ commit: 'a'.repeat(40), attempt: 1, verdict: 'passed', checks: [], pramanVersion: 'v', workshopUrl: 'u', buildSeconds: 30, beforeVideoUrl: null, afterVideoUrl: null, provedAt: '' }, { commit: 'b'.repeat(40), attempt: 2, verdict: 'failed', checks: [], pramanVersion: 'v', workshopUrl: 'u', buildSeconds: 30, beforeVideoUrl: null, afterVideoUrl: null, provedAt: '' }],
  };
  const row = costOf(run);
  assert.equal(row.runId, 'r1');
  assert.equal(row.number, 1);
  assert.equal(row.inputTokens, 30);
  assert.equal(row.outputTokens, 13);
  assert.equal(row.aiUsd, 0.35);
  assert.equal(row.buildMinutes, 1);
  assert.equal(row.at, '2026-12-20T09:30:00.000Z');
});

test('money is rounded to six decimals', () => {
  const run: Run = { ...base(), handoffs: [{ id: 'h1', runId: 'r1', department: 'product', role: 'maker', startedAt: '', endedAt: null, outcome: 'accepted', received: '', produced: '', reason: null, links: [], use: { model: 'm', family: 'f', inputTokens: 1, outputTokens: 1, costUsd: 0.1234567 } }] };
  assert.equal(costOf(run).aiUsd, 0.123457);
});

test('no handoffs means zero tokens, not an invented figure', () => {
  const row = costOf(base());
  assert.equal(row.inputTokens, 0);
  assert.equal(row.outputTokens, 0);
  assert.equal(row.aiUsd, 0);
  assert.equal(row.buildMinutes, 0);
});

test('costsOf maps every run in order', () => {
  const rows = costsOf([{ ...base(), id: 'r1', number: 1 }, { ...base(), id: 'r2', number: 2 }]);
  assert.deepEqual(rows.map((r) => r.runId), ['r1', 'r2']);
});
