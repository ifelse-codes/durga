// Test fixtures for the fake bridge. Never shipped: the production build aliases
// @forge/bridge to the real package and never imports this directory.
import type {
  CheckResult, Complaint, DecisionCard, Department, Handoff, Link, Problem,
  Proof, Requirement, Review, Run, SecurityResult, Verdict,
} from '../../../contracts/types.ts';
import type { Connection, CostRow, Limits, MemoryEntry, Overview, RunContext, RunSummary, WhyStep } from '../../../contracts/api.ts';

export type SceneName =
  | 'empty' | 'running' | 'choose' | 'ship' | 'rejected' | 'not-proven'
  | 'blocked' | 'undone' | 'done' | 'recorded' | 'error' | 'slow' | 'limit'
  | 'judge-break' | 'judge-preparing' | 'judge-bad';

const COMMIT = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0'; // 40 chars
const PREV = 'f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1';
const PLANTED = 'b1b2b3b4b5b6b7b8b9c0c1c2c3c4c5c6c7c8c9d0';
const BAD = 'c1c2c3c4c5c6c7c8c9d0d1d2d3d4d5d6d7d8d9e0';
const ISO = (offsetMin: number) => new Date(Date.now() + offsetMin * 60000).toISOString();

const https = (product: Link['product'], label: string, path = ''): Link => ({
  product, label, url: `https://example.com/${product}${path}`,
});

const MODELS = {
  'gpt-oss': 'gpt-oss-120b',
  glm: 'glm-4.7-flash',
  gemma: 'gemma-4-26b',
} as const;
type ModelFamily = keyof typeof MODELS;

const use = (family: ModelFamily, n = 1) => ({ model: MODELS[family], family, inputTokens: 1200 * n, outputTokens: 300 * n, costUsd: 0.0021 * n });

function handoff(department: Department, role: 'maker' | 'checker', opts: {
  startedAt: string; endedAt: string | null; outcome: Handoff['outcome'];
  received: string; produced: string; reason?: string | null; links?: Link[]; family?: ModelFamily;
}): Handoff {
  return {
    id: `h-${department}-${role}`, runId: 'r1', department, role,
    startedAt: opts.startedAt, endedAt: opts.endedAt, outcome: opts.outcome,
    received: opts.received, produced: opts.produced, reason: opts.reason ?? null,
    links: opts.links ?? [], use: opts.family ? use(opts.family) : null,
  };
}

function proof(attempt: number, verdict: Verdict, opts: {
  checks?: CheckResult[]; provedAt?: string; buildSeconds?: number;
} = {}): Proof {
  const checks = opts.checks ?? [
    { id: 'c1', requirementIds: ['R1'], what: 'Search matches case-insensitively', verdict },
    { id: 'c2', requirementIds: ['R2'], what: 'Basket keeps its items across tabs', verdict },
  ];
  return {
    commit: COMMIT, attempt, verdict, checks,
    pramanVersion: '0.4.1', workshopUrl: `https://example.com/workshop/${attempt}`,
    buildSeconds: opts.buildSeconds ?? 74, beforeVideoUrl: `https://example.com/loom/before-${attempt}`,
    afterVideoUrl: `https://example.com/loom/after-${attempt}`,
    provedAt: opts.provedAt ?? ISO(-12),
  };
}

const review = (verdict: 'ACCEPT' | 'REJECT', defects: string[] = []): Review => ({
  commit: COMMIT, verdict, inputsSha: 'inputs-1', defects,
  requirements: [{ id: 'R1', state: 'SHIPPED' }, { id: 'R2', state: 'SHIPPED' }],
  prevHash: PREV, hash: 'review-hash', model: 'glm-4.7-flash', family: 'glm',
});

const security = (clear: boolean): SecurityResult => ({
  commit: COMMIT, clear,
  findings: clear ? [] : [{ rule: 'no-secrets', file: 'shop/js/discount.js', line: 3, note: 'Hard-coded key', disputed: false }],
});

const complaints: Complaint[] = [
  { issueKey: 'D-101', summary: 'Search does not find "mug"', text: 'When I search for mug nothing comes back, but Mug works.', reporterAccountId: 'u1', url: 'https://example.com/jira/D-101' },
];

const problems: Problem[] = [
  { id: 'p1', title: 'Search is case-sensitive', summary: 'The search matches Mug but not mug.', quotes: [{ issueKey: 'D-101', text: 'search for mug' }] },
];

const requirements: Requirement[] = [
  { id: 'R1', when: 'a shopper searches "mug"', then: 'the mug appears' },
  { id: 'R2', when: 'a shopper closes the tab', then: 'the basket keeps its items' },
];

function makeRun(over: Partial<Run> & Pick<Run, 'stage' | 'status' | 'number' | 'title'>): Run {
  const base: Run = {
    id: 'r1', installationId: 'i1', number: over.number, title: over.title,
    stage: over.stage, status: over.status, attempt: over.attempt ?? 1,
    issueKey: 'D-101', startedBy: 'u1', startedAt: ISO(-40), updatedAt: ISO(-1),
    complaints, problems, chosenProblemId: 'p1', requirements,
    allowedFiles: ['shop/js/search.js'], testsSha: 'tests-1',
    branch: 'feature/durga-fix', commit: null, pullRequestUrl: null,
    handoffs: [], proofs: [], reviews: [], security: [], cards: [], releases: [], links: [],
    recorded: false, blockedReason: null,
  };
  return { ...base, ...over };
}

const recentSummaries = (runs: Run[]): RunSummary[] =>
  runs.map((r) => ({
    id: r.id, number: r.number, title: r.title, stage: r.stage, status: r.status,
    startedAt: r.startedAt, updatedAt: r.updatedAt, issueKey: r.issueKey,
    proof: r.proofs.at(-1)?.verdict ?? null, recorded: r.recorded,
    tickets: [...new Set([...r.complaints.map((c) => c.issueKey), ...(r.issueKey ? [r.issueKey] : [])])],
  }));

const defaultLimits: Limits = { runsToday: 1, runsPerDay: 10, aiUsdToday: 0.42, aiUsdPerDay: 2, cardsToday: 1, cardsPerDay: 20 };

interface Store {
  runs: Run[];
  limits: Limits;
  memory: MemoryEntry[];
  costs: CostRow[];
  connections: Connection[];
  context: RunContext;
  sampleDataReady: boolean;
  canSetUp: boolean;
  cannotReason: string;
  shop: Overview['shop'];
  slow: boolean;
  failOverview: boolean;
}

function buildRuns(scene: SceneName): { runs: Run[]; limits: Limits } {
  switch (scene) {
    case 'empty': {
      return { runs: [], limits: { ...defaultLimits, runsToday: 0, aiUsdToday: 0, cardsToday: 0 } };
    }
    case 'running': {
      const run = makeRun({
        number: 4, title: 'Search misses lowercase "mug"', stage: 'code', status: 'running', attempt: 1, commit: COMMIT,
        handoffs: [
          handoff('support', 'maker', { startedAt: ISO(-38), endedAt: ISO(-34), outcome: 'accepted', received: 'D-101', produced: 'A clean complaint', links: [https('jira', 'D-101')], family: 'gpt-oss' }),
          handoff('product', 'maker', { startedAt: ISO(-32), endedAt: ISO(-28), outcome: 'accepted', received: 'Complaint', produced: 'One problem', family: 'gpt-oss' }),
          handoff('design', 'maker', { startedAt: ISO(-26), endedAt: ISO(-22), outcome: 'accepted', received: 'Problem', produced: 'A design', family: 'gpt-oss' }),
          handoff('engineering', 'maker', { startedAt: ISO(-14), endedAt: null, outcome: 'working', received: 'Design', produced: 'A fix in progress', family: 'gpt-oss' }),
        ],
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'choose': {
      const card: DecisionCard = {
        id: 'k1', runId: 'r1', kind: 'choose', question: 'Which problem should we fix first?',
        choices: [
          { id: 'c1', label: 'Case-sensitive search', detail: 'Search misses "mug".' },
          { id: 'c2', label: 'Basket lost on reload', detail: 'Tab close empties the basket.' },
          { id: 'c3', label: 'Postcode rejects BA11AA', detail: 'No-space postcodes fail.' },
          { id: 'c4', label: 'Free delivery boundary', detail: 'Exactly £40 is charged.' },
        ],
        proofLine: 'Four faults found in the shop.', ifNoAnswer: 'Nothing starts.',
        commit: null, videoUrl: null, createdAt: ISO(-5), expiresAt: ISO(60), answer: null,
      };
      const run = makeRun({
        number: 5, title: 'A complaint about the search', stage: 'choose', status: 'waiting', attempt: 1,
        cards: [card],
        handoffs: [handoff('support', 'maker', { startedAt: ISO(-20), endedAt: ISO(-10), outcome: 'accepted', received: 'D-101', produced: 'Four faults found', links: [https('jira', 'D-101')], family: 'gpt-oss' })],
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'ship': {
      const card: DecisionCard = {
        id: 'k1', runId: 'r1', kind: 'ship', question: 'Ship this fix to the live shop?',
        choices: [
          { id: 'ship', label: 'Ship it', detail: 'The fix goes live.' },
          { id: 'hold', label: 'Hold', detail: 'Keep it off the live shop.' },
        ],
        proofLine: '4 of 4 checks passed.', ifNoAnswer: 'It stays held.',
        commit: COMMIT, videoUrl: `https://example.com/loom/ship`, createdAt: ISO(-4), expiresAt: ISO(60), answer: null,
      };
      const run = makeRun({
        number: 6, title: 'Search fix, ready to ship', stage: 'ship', status: 'waiting', attempt: 1, commit: COMMIT,
        cards: [card],
        proofs: [proof(1, 'passed')],
        reviews: [review('ACCEPT')],
        security: [security(true)],
        handoffs: [
          handoff('engineering', 'maker', { startedAt: ISO(-30), endedAt: ISO(-22), outcome: 'accepted', received: 'Design', produced: 'The fix', family: 'gpt-oss' }),
          handoff('quality', 'maker', { startedAt: ISO(-20), endedAt: ISO(-16), outcome: 'accepted', received: 'Fix', produced: '4 of 4 checks passed', family: 'gpt-oss' }),
          handoff('security', 'checker', { startedAt: ISO(-18), endedAt: ISO(-15), outcome: 'accepted', received: 'Fix', produced: 'Scan clear', family: 'glm' }),
        ],
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'rejected': {
      const failed = proof(1, 'failed', {
        checks: [
          { id: 'c1', requirementIds: ['R1'], what: 'Search matches case-insensitively', verdict: 'passed' },
          { id: 'c2', requirementIds: ['R2'], what: 'Basket keeps its items across tabs', verdict: 'failed' },
        ],
      });
      const run = makeRun({
        number: 7, title: 'Basket fix, second try', stage: 'code', status: 'running', attempt: 2, commit: COMMIT,
        proofs: [failed],
        reviews: [review('REJECT', ['The basket fix broke sessionStorage.'])],
        handoffs: [
          handoff('engineering', 'maker', { startedAt: ISO(-60), endedAt: ISO(-50), outcome: 'accepted', received: 'Design', produced: 'First fix', family: 'gpt-oss' }),
          handoff('quality', 'checker', { startedAt: ISO(-48), endedAt: ISO(-40), outcome: 'rejected', received: 'First fix', produced: 'Proof failed', reason: 'Basket check failed', family: 'gpt-oss' }),
          handoff('engineering', 'maker', { startedAt: ISO(-10), endedAt: null, outcome: 'working', received: 'Failed proof', produced: 'Second try', family: 'gemma' }),
        ],
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'not-proven': {
      const run = makeRun({
        number: 8, title: 'Search fix, proof blocked', stage: 'prove', status: 'blocked', attempt: 1, commit: COMMIT,
        blockedReason: 'The proof could not run in the workshop.',
        proofs: [proof(1, 'not_proven', { checks: [] })],
        handoffs: [
          handoff('engineering', 'maker', { startedAt: ISO(-40), endedAt: ISO(-30), outcome: 'accepted', received: 'Design', produced: 'The fix', family: 'gpt-oss' }),
          handoff('quality', 'maker', { startedAt: ISO(-28), endedAt: ISO(-20), outcome: 'working', received: 'Fix', produced: 'Proof not proven', family: 'gpt-oss' }),
        ],
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'blocked': {
      const run = makeRun({
        number: 9, title: 'Search fix, waiting on a person', stage: 'gather', status: 'blocked', attempt: 1,
        blockedReason: 'The workshop needs a Loom token to record the proof.',
        handoffs: [
          handoff('engineering', 'maker', { startedAt: ISO(-40), endedAt: ISO(-30), outcome: 'accepted', received: 'Design', produced: 'The fix', family: 'gpt-oss' }),
        ],
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'undone': {
      const run = makeRun({
        number: 10, title: 'Search fix, later undone', stage: 'done', status: 'undone', attempt: 1, commit: COMMIT,
        proofs: [proof(1, 'passed')], reviews: [review('ACCEPT')], security: [security(true)],
        releases: [{ commit: COMMIT, previousCommit: PREV, liveAt: ISO(-20), undoneAt: ISO(-5), undoReason: 'The delivery fee was wrong.' }],
        handoffs: [
          handoff('engineering', 'maker', { startedAt: ISO(-60), endedAt: ISO(-50), outcome: 'accepted', received: 'Design', produced: 'The fix', family: 'gpt-oss' }),
          handoff('operations', 'maker', { startedAt: ISO(-22), endedAt: ISO(-20), outcome: 'accepted', received: 'Fix', produced: 'Live', family: 'gpt-oss' }),
        ],
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'done': {
      const run = makeRun({
        number: 11, title: 'Search now finds "mug"', stage: 'done', status: 'done', attempt: 1, commit: COMMIT,
        proofs: [proof(1, 'passed')], reviews: [review('ACCEPT')], security: [security(true)],
        releases: [{ commit: COMMIT, previousCommit: PREV, liveAt: ISO(-30), undoneAt: null, undoReason: null }],
        cards: [{
          id: 'k1', runId: 'r1', kind: 'ship', question: 'Ship this fix to the live shop?',
          choices: [{ id: 'ship', label: 'Ship it', detail: '' }, { id: 'hold', label: 'Hold', detail: '' }],
          proofLine: '4 of 4 checks passed.', ifNoAnswer: 'It stays held.', commit: COMMIT,
          videoUrl: null, createdAt: ISO(-60), expiresAt: ISO(-50),
          answer: { choiceId: 'ship', accountId: 'u1', at: ISO(-55) },
        }],
        handoffs: [
          handoff('support', 'maker', { startedAt: ISO(-120), endedAt: ISO(-110), outcome: 'accepted', received: 'D-101', produced: 'Complaint', family: 'gpt-oss' }),
          handoff('engineering', 'maker', { startedAt: ISO(-90), endedAt: ISO(-70), outcome: 'accepted', received: 'Design', produced: 'The fix', family: 'gpt-oss' }),
          handoff('quality', 'maker', { startedAt: ISO(-65), endedAt: ISO(-58), outcome: 'accepted', received: 'Fix', produced: '4 of 4 passed', family: 'gpt-oss' }),
          handoff('security', 'checker', { startedAt: ISO(-62), endedAt: ISO(-56), outcome: 'accepted', received: 'Fix', produced: 'Scan clear', family: 'glm' }),
          handoff('release', 'maker', { startedAt: ISO(-40), endedAt: ISO(-30), outcome: 'accepted', received: 'Approval', produced: 'Shipped', family: 'gpt-oss' }),
          handoff('operations', 'maker', { startedAt: ISO(-28), endedAt: ISO(-25), outcome: 'accepted', received: 'Shipped', produced: 'Live', family: 'gpt-oss' }),
          handoff('support', 'maker', { startedAt: ISO(-24), endedAt: ISO(-20), outcome: 'accepted', received: 'Live', produced: 'Reply sent', links: [https('jsm', 'Reply')], family: 'gpt-oss' }),
        ],
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'judge-break': {
      const run = makeRun({
        number: 12, title: 'Search fix after Break it', stage: 'prove', status: 'running', attempt: 1, commit: PLANTED,
        judge: { breakIt: { by: 'u1', at: ISO(-3), commit: PLANTED }, badRelease: null },
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'judge-preparing': {
      const run = makeRun({
        number: 13, title: 'Search fix while Break it prepares', stage: 'ship', status: 'running', attempt: 1, commit: COMMIT,
        judge: { breakIt: { by: 'u1', at: ISO(-1), commit: null }, badRelease: null },
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'judge-bad': {
      const run = makeRun({
        number: 14, title: 'Search fix after a bad release', stage: 'watch', status: 'running', attempt: 1, commit: COMMIT,
        proofs: [proof(1, 'passed')], reviews: [review('ACCEPT')], security: [security(true)],
        releases: [
          { commit: COMMIT, previousCommit: PREV, liveAt: ISO(-30), undoneAt: null, undoReason: null },
          { commit: BAD, previousCommit: COMMIT, liveAt: ISO(-4), undoneAt: null, undoReason: null },
        ],
        judge: { breakIt: null, badRelease: { by: 'u1', at: ISO(-3), commit: BAD } },
      });
      return { runs: [run], limits: defaultLimits };
    }
    case 'recorded': {
      const done = buildRuns('done').runs[0]!;
      const run: Run = { ...done, recorded: true, number: 3, title: 'A replay of the search fix' };
      return { runs: [run], limits: defaultLimits };
    }
    case 'error': {
      const running = buildRuns('running').runs[0]!;
      return { runs: [running], limits: defaultLimits };
    }
    case 'limit': {
      const running = buildRuns('running').runs[0]!;
      return {
        runs: [running],
        limits: { runsToday: 10, runsPerDay: 10, aiUsdToday: 2, aiUsdPerDay: 2, cardsToday: 20, cardsPerDay: 20 },
      };
    }
    default: {
      return buildRuns('running');
    }
  }
}

const memory: MemoryEntry[] = [
  { id: 'm1', kind: 'decision', title: 'Shipped the search fix', body: 'The case-insensitive search fix was approved and shipped.', at: ISO(-120), runId: 'r1', department: 'release', links: [https('bitbucket', 'The commit')] },
  { id: 'm2', kind: 'lesson', title: 'Postcode regex was too strict', body: 'Accept the no-space form and normalise before checking.', at: ISO(-240), runId: 'r2', department: 'engineering', links: [] },
  { id: 'm3', kind: 'decision', title: 'Held the basket fix', body: 'The first basket fix failed its proof and was held.', at: ISO(-180), runId: 'r3', department: 'quality', links: [] },
];

const costs: CostRow[] = [
  { runId: 'r1', number: 4, title: 'Search misses lowercase "mug"', aiUsd: 0.42, buildMinutes: 3.2, inputTokens: 12400, outputTokens: 3100, at: ISO(-120) },
  { runId: 'r2', number: 3, title: 'A replay of the search fix', aiUsd: 0.18, buildMinutes: 1.1, inputTokens: 5200, outputTokens: 1300, at: ISO(-300) },
];

const connections: Connection[] = [
  { id: 'jira', name: 'Jira', state: 'ok', detail: 'Connected', checkedAt: ISO(-1) },
  { id: 'jsm', name: 'Jira Service Management', state: 'ok', detail: 'Connected', checkedAt: ISO(-1) },
  { id: 'confluence', name: 'Confluence', state: 'problem', detail: 'Space not linked yet', checkedAt: ISO(-1) },
  { id: 'bitbucket', name: 'Bitbucket', state: 'ok', detail: 'Connected', checkedAt: ISO(-1) },
  { id: 'loom', name: 'Loom', state: 'unknown', detail: 'Not checked', checkedAt: null },
  { id: 'ai', name: 'AI models', state: 'ok', detail: '3 models allowed', checkedAt: ISO(-1) },
  { id: 'shop', name: 'The demo shop', state: 'ok', detail: 'Healthy', checkedAt: ISO(-1) },
  { id: 'frontdoor', name: 'The front door', state: 'ok', detail: 'Reachable', checkedAt: ISO(-1) },
];

export function whySteps(runId: string): WhyStep[] {
  return [
    { label: 'A complaint arrived', detail: 'D-101: search for "mug" found nothing.', at: ISO(-120), link: https('jira', 'D-101') },
    { label: 'A problem was chosen', detail: 'Search is case-sensitive.', at: ISO(-110), link: null },
    { label: 'A spec and a fix were written', detail: 'Two files changed in the shop.', at: ISO(-90), link: https('bitbucket', 'The commit') },
    { label: 'The proof passed', detail: '4 of 4 checks passed under Praman 0.4.1.', at: ISO(-60), link: https('loom', 'The proof video') },
    { label: 'A person approved', detail: 'Swiped right to ship.', at: ISO(-55), link: null },
    { label: 'It went live', detail: `Run ${runId} is live in the shop.`, at: ISO(-30), link: https('shop', 'The shop') },
  ];
}

function contextForScene(scene: SceneName): RunContext {
  if (scene === 'empty') return { owner: null, teams: [], goals: [], available: true, reason: null };
  if (scene === 'error') {
    return {
      owner: null, teams: [], goals: [], available: false,
      reason: 'Teamwork Graph is not available here. A required permission may be missing.',
    };
  }
  if (scene === 'blocked') {
    return { owner: { accountId: 'u1', name: 'Asha Rao' }, teams: [], goals: [], available: true, reason: null };
  }
  return {
    owner: { accountId: 'u1', name: 'Asha Rao' },
    teams: [{ id: 'team-storefront', name: 'Storefront' }],
    goals: [{ id: 'goal-search', name: 'Make search forgiving', url: 'https://example.com/goals/search' }],
    available: true,
    reason: null,
  };
}

export function buildStore(scene: SceneName): Store {
  const { runs, limits } = buildRuns(scene);
  const ready = runs.length > 0;
  return {
    runs, limits, memory, costs, connections, context: contextForScene(scene),
    sampleDataReady: ready, canSetUp: !ready, cannotReason: ready ? '' : 'There are no sample complaints yet.',
    shop: ready ? { url: 'https://example.com/shop', liveCommit: COMMIT, healthy: true, checkedAt: ISO(-1) } : null,
    slow: scene === 'slow', failOverview: scene === 'error',
  };
}

/** Whether each judge button can be pressed now, matching the Worker's real rules. */
function judgeButtons(run: Run | null, liveCommit: string | null): Pick<Overview, 'breakIt' | 'badRelease'> {
  const off = (reason: string) => ({ enabled: false, reason });
  const breakReason = 'Break it works while a change is being proved or waits for a swipe.';
  const badReason = 'Bad release works after a run is live and healthy.';
  if (!run) return { breakIt: off(breakReason), badRelease: off(badReason) };
  const breakIt = run.judge?.breakIt ? off('Already used in this run.')
    : !run.commit ? off('There is nothing to break yet.')
    : run.stage === 'prove' || run.stage === 'gather' || run.stage === 'ship' ? { enabled: true, reason: '' }
    : off(breakReason);
  const lastRelease = run.releases.at(-1);
  const badRelease = run.judge?.badRelease ? off('Already used in this run.')
    : run.status === 'done' && run.commit !== null && lastRelease && lastRelease.commit === run.commit
      && lastRelease.undoneAt === null && liveCommit === run.commit ? { enabled: true, reason: '' }
    : off(badReason);
  return { breakIt, badRelease };
}

export function overviewFrom(store: Store): Overview {
  const notFinished = store.runs.find((r) => r.status === 'running' || r.status === 'waiting' || r.status === 'blocked');
  const current = notFinished ?? store.runs[store.runs.length - 1] ?? null;
  return {
    current,
    recent: recentSummaries(store.runs),
    limits: store.limits,
    sampleDataReady: store.sampleDataReady,
    shop: store.shop,
    ...judgeButtons(current, store.shop?.liveCommit ?? null),
  };
}

export function summaryFrom(run: Run): RunSummary {
  return {
    id: run.id, number: run.number, title: run.title, stage: run.stage, status: run.status,
    startedAt: run.startedAt, updatedAt: run.updatedAt, issueKey: run.issueKey,
    proof: run.proofs.at(-1)?.verdict ?? null, recorded: run.recorded,
    tickets: [...new Set([...run.complaints.map((c) => c.issueKey), ...(run.issueKey ? [run.issueKey] : [])])],
  };
}
