// The fake @forge/bridge for `npm run dev:fake`. It serves the fixtures behind
// the same `invoke` surface the app uses, so the app code never knows the
// difference. This file is only reachable through the Vite alias in fake mode.
import { buildStore, overviewFrom, summaryFrom, whySteps, type SceneName } from './fixtures.ts';
import type { Run } from '../../../contracts/types.ts';

const SCENES: SceneName[] = [
  'empty', 'running', 'choose', 'ship', 'rejected', 'not-proven',
  'blocked', 'undone', 'done', 'recorded', 'error', 'slow', 'limit',
];

function scene(): SceneName {
  const value = new URLSearchParams(window.location.search).get('scene') ?? 'running';
  return (SCENES as string[]).includes(value) ? (value as SceneName) : 'running';
}

// A fresh store per page load. Mutations from answerCard / stopRun / etc. stay
// in memory for the life of the tab, exactly enough to demo the flows.
const store = buildStore(scene());

const ok = (data: unknown) => ({ ok: true, data });
const err = (code: string, message: string) => ({ ok: false, error: { code, message } });

const delay = () => (store.slow ? new Promise((r) => setTimeout(r, 1500)) : Promise.resolve());

async function invoke(key: string, payload: Record<string, unknown>): Promise<unknown> {
  await delay();
  switch (key) {
    case 'getOverview': {
      if (store.failOverview) return err('overview', 'The Durga service did not answer.');
      return ok(overviewFrom(store));
    }
    case 'getRun': {
      const run = store.runs.find((r) => r.id === payload.runId);
      return run ? ok(run) : err('not_found', 'No such run.');
    }
    case 'getRecordedRun': {
      const run = store.runs.find((r) => r.status === 'done');
      return ok(run ? { ...run, recorded: true } : null);
    }
    case 'listRuns': {
      return ok(store.runs.map(summaryFrom));
    }
    case 'answerCard': {
      const cardId = payload.cardId as string;
      const choiceId = payload.choiceId as string;
      const commit = (payload.commit as string | null) ?? null;
      for (const run of store.runs) {
        const card = run.cards.find((c) => c.id === cardId);
        if (!card) continue;
        // Refuse an answer for a different commit than the card was shown for.
        if (card.commit !== null && card.commit !== commit) {
          return err('stale', 'This card is for a different commit. Refresh and try again.');
        }
        card.answer = { choiceId, accountId: 'u1', at: new Date().toISOString() };
        if (card.kind === 'ship') {
          run.stage = choiceId === 'ship' ? 'golive' : 'ship';
          run.status = 'running';
        } else {
          run.chosenProblemId = choiceId;
          run.stage = 'spec';
          run.status = 'running';
        }
        run.updatedAt = new Date().toISOString();
        return ok(run);
      }
      return err('not_found', 'No such card.');
    }
    case 'stopRun': {
      const run = store.runs.find((r) => r.id === payload.runId);
      if (!run) return err('not_found', 'No such run.');
      run.status = 'stopped';
      run.updatedAt = new Date().toISOString();
      return ok(run);
    }
    case 'breakIt': {
      const run = store.runs.find((r) => r.id === payload.runId);
      if (!run) return err('not_found', 'No such run.');
      if (store.shop) store.shop.healthy = false;
      run.stage = 'gather';
      run.status = 'running';
      run.updatedAt = new Date().toISOString();
      return ok(run);
    }
    case 'badRelease': {
      const current = store.runs[store.runs.length - 1];
      if (!current) return err('not_found', 'No run to release.');
      current.status = 'undone';
      current.releases.push({
        commit: current.commit ?? 'x'.repeat(40), previousCommit: null,
        liveAt: new Date().toISOString(), undoneAt: new Date().toISOString(),
        undoReason: 'A bad release was undone.',
      });
      current.updatedAt = new Date().toISOString();
      return ok(current);
    }
    case 'getMemory': {
      return ok(store.memory);
    }
    case 'getWhy': {
      return ok(whySteps(String(payload.runId)));
    }
    case 'getContext': {
      const run = store.runs.find((r) => r.id === payload.runId);
      if (!run) return err('hidden', 'You cannot see the requests behind this run, so it is hidden.');
      return ok(store.context);
    }
    case 'getCosts': {
      return ok({ rows: store.costs, limits: store.limits });
    }
    case 'getSetup': {
      return ok({
        connections: store.connections,
        sampleDataReady: store.sampleDataReady,
        canSetUp: store.canSetUp,
        cannotReason: store.cannotReason,
      });
    }
    case 'addSampleData': {
      store.sampleDataReady = true;
      store.canSetUp = false;
      store.cannotReason = '';
      return ok({ complaints: 3 });
    }
    case 'startRun': {
      const number = store.runs.reduce((m, r) => Math.max(m, r.number), 0) + 1;
      const template = buildStore('running').runs[0]!;
      const next: Run = { ...template, number, stage: 'intake', status: 'running', updatedAt: new Date().toISOString() };
      store.runs.unshift(next);
      return ok(next);
    }
    default:
      return err('unknown', 'Unknown resolver.');
  }
}

const router = {
  open(url: string): void {
    // The fake bridge never really navigates.
    void url;
  },
};

const view = {
  theme: {
    enable: () => Promise.resolve({}),
  },
};

export { invoke, router, view };
