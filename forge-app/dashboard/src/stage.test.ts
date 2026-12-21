import { describe, expect, it } from 'vitest';
import {
  FLOOR_ORDER, STAGE_ROOMS, isActive, isFinal, isRejected, rejectReason,
  runRooms, stageInWords, stageWord, statusWord, summaryStage,
} from './stage.ts';
import type { Run } from '../../../contracts/types.ts';

const run = (over: Partial<Run>): Run => ({
  id: 'r1', installationId: 'i1', number: 1, title: 't', stage: 'code', status: 'running', attempt: 1,
  issueKey: 'D-1', startedBy: 'u1', startedAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:05:00Z',
  complaints: [], problems: [], chosenProblemId: null, requirements: [], allowedFiles: [], testsSha: null,
  branch: null, commit: null, pullRequestUrl: null, handoffs: [], proofs: [], reviews: [], security: [],
  cards: [], releases: [], links: [], recorded: false, blockedReason: null, ...over,
});

describe('stage and status words', () => {
  it('maps every stage to words', () => {
    expect(stageWord('code')).toBe('Code');
    expect(stageWord('golive')).toBe('Go live');
    expect(stageWord('done')).toBe('Done');
  });
  it('maps every status to words', () => {
    expect(statusWord('running')).toBe('Working');
    expect(statusWord('waiting')).toBe('Waiting for you');
    expect(statusWord('blocked')).toBe('Blocked');
    expect(statusWord('undone')).toBe('Undone, the old version is back');
  });
  it('never calls an undone run done', () => {
    expect(stageInWords(run({ stage: 'done', status: 'undone' }))).toBe('Undone, the old version is back');
    expect(summaryStage({ stage: 'done', status: 'undone' })).toBe('Undone, the old version is back');
  });
});

describe('status-to-stage mapping', () => {
  it('puts tests and proof in quality and security', () => {
    expect([...STAGE_ROOMS.prove]).toEqual(['quality', 'security']);
    expect([...STAGE_ROOMS.tests]).toEqual(['quality', 'security']);
  });
  it('puts code in engineering and spec in product', () => {
    expect([...STAGE_ROOMS.code]).toEqual(['engineering']);
    expect([...STAGE_ROOMS.spec]).toEqual(['product']);
  });
  it('has no room when done', () => {
    expect(STAGE_ROOMS.done).toEqual([]);
  });
  it('keeps floor order clockwise', () => {
    expect([...FLOOR_ORDER]).toEqual([
      'support', 'product', 'design', 'engineering', 'quality', 'security', 'release', 'operations',
    ]);
  });
});

describe('runRooms', () => {
  it('returns the active rooms and nothing once final', () => {
    expect(runRooms(run({ stage: 'prove', status: 'running' }))).toEqual(['quality', 'security']);
    expect(runRooms(run({ stage: 'done', status: 'done' }))).toEqual([]);
  });
});

describe('isActive / isFinal', () => {
  it('treats running, waiting and blocked as active', () => {
    expect(isActive('running')).toBe(true);
    expect(isActive('waiting')).toBe(true);
    expect(isActive('blocked')).toBe(true);
    expect(isActive('done')).toBe(false);
    expect(isFinal('stopped')).toBe(true);
  });
});

describe('rejection', () => {
  it('detects a failed proof and reports the failing check', () => {
    const r = run({
      stage: 'code', status: 'running', attempt: 2,
      proofs: [{ commit: 'a'.repeat(40), attempt: 1, verdict: 'failed',
        checks: [{ id: 'c1', requirementIds: ['R1'], what: 'The basket check failed', verdict: 'failed' }],
        pramanVersion: 'v', workshopUrl: 'https://example.com/w', buildSeconds: 1, beforeVideoUrl: null, afterVideoUrl: null,
        provedAt: '2026-12-20T10:10:00Z' }],
    });
    expect(isRejected(r)).toBe(true);
    expect(rejectReason(r)).toBe('The basket check failed');
    expect(stageInWords(r)).toBe('Back in Engineering');
  });

  it('treats not proven as a rejection of the proof', () => {
    const r = run({
      stage: 'prove', status: 'blocked',
      proofs: [{ commit: 'a'.repeat(40), attempt: 1, verdict: 'not_proven', checks: [],
        pramanVersion: 'v', workshopUrl: 'https://example.com/w', buildSeconds: 1, beforeVideoUrl: null, afterVideoUrl: null,
        provedAt: '2026-12-20T10:10:00Z' }],
    });
    expect(isRejected(r)).toBe(true);
    expect(rejectReason(r)).toBe('The proof was not proven.');
  });
});
