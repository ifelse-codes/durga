// The test data must tell the same truth as the product: real models, and a
// rule that matches what actually happens when nobody answers.
import { describe, expect, it } from 'vitest';
import { buildStore, overviewFrom, type SceneName } from '../dev/fixtures.ts';

const REAL_MODELS = ['gpt-oss-120b', 'glm-4.7-flash', 'gemma-4-26b'];
const SCENES: SceneName[] = [
  'running', 'choose', 'ship', 'rejected', 'not-proven', 'blocked', 'undone', 'done',
  'judge-break', 'judge-preparing', 'judge-bad',
];

describe('test data', () => {
  it('says nothing starts when nobody answers the choose card', () => {
    const card = buildStore('choose').runs[0]?.cards[0];
    expect(card?.kind).toBe('choose');
    expect(card?.ifNoAnswer).toBe('Nothing starts.');
  });

  it('uses only the real model names', () => {
    for (const scene of SCENES) {
      for (const run of buildStore(scene).runs) {
        for (const handoff of run.handoffs) {
          if (handoff.use) expect(REAL_MODELS).toContain(handoff.use.model);
        }
      }
    }
  });

  it('has a blocked run with a reason', () => {
    const run = buildStore('blocked').runs[0];
    expect(run?.status).toBe('blocked');
    expect(run?.blockedReason).toBeTruthy();
  });

  it('has a rejected Quality checker handoff with a reason', () => {
    const rejected = buildStore('rejected').runs.flatMap((r) => r.handoffs).find((h) =>
      h.department === 'quality' && h.role === 'checker' && h.outcome === 'rejected',
    );
    expect(rejected).toBeDefined();
    expect(rejected?.reason).toBeTruthy();
  });

  it('has owner, team and goal context fixtures for happy, empty and unavailable states', () => {
    const happy = buildStore('running').context;
    expect(happy.available).toBe(true);
    expect(happy.owner?.name).toBeTruthy();
    expect(happy.teams.length).toBeGreaterThan(0);
    expect(happy.goals.length).toBeGreaterThan(0);
    expect(happy.goals.every((goal) => goal.url?.startsWith('https://'))).toBe(true);

    const empty = buildStore('empty').context;
    expect(empty.available).toBe(true);
    expect(empty.teams).toHaveLength(0);
    expect(empty.goals).toHaveLength(0);

    const unavailable = buildStore('error').context;
    expect(unavailable.available).toBe(false);
    expect(unavailable.reason).toBeTruthy();
  });

  it('has enabled and disabled judge buttons with plain reasons', () => {
    const ship = overviewFrom(buildStore('ship'));
    expect(ship.breakIt).toEqual({ enabled: true, reason: '' });
    expect(ship.badRelease).toEqual({
      enabled: false,
      reason: 'Bad release works after a run is live and healthy.',
    });

    const done = overviewFrom(buildStore('done'));
    expect(done.badRelease).toEqual({ enabled: true, reason: '' });
    expect(done.breakIt).toEqual({
      enabled: false,
      reason: 'Break it works while a change is being proved or waits for a swipe.',
    });

    const running = overviewFrom(buildStore('running'));
    expect(running.breakIt.enabled).toBe(false);
    expect(running.breakIt.reason).toBeTruthy();
    expect(running.badRelease.enabled).toBe(false);
    expect(running.badRelease.reason).toBeTruthy();

    const used = overviewFrom(buildStore('judge-break'));
    expect(used.breakIt).toEqual({ enabled: false, reason: 'Already used in this run.' });
  });

  it('has fixtures for both judge lines and a prepared one', () => {
    const broken = buildStore('judge-break').runs[0];
    expect(broken?.judge?.breakIt?.commit).toHaveLength(40);
    expect(broken?.judge?.badRelease).toBeNull();

    const preparing = buildStore('judge-preparing').runs[0];
    expect(preparing?.judge?.breakIt?.commit).toBeNull();

    const bad = buildStore('judge-bad').runs[0];
    expect(bad?.judge?.badRelease?.commit).toHaveLength(40);
    expect(bad?.judge?.breakIt).toBeNull();
  });
});
