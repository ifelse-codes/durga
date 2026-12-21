const test = require('node:test');
const assert = require('node:assert/strict');
const graph = require('./graph');

const CLOUD = 'cloud-1';

function kvsStore() {
  const map = new Map();
  const counts = { get: 0, set: 0 };
  return {
    map,
    counts,
    get: async (key) => { counts.get += 1; return map.get(key); },
    set: async (key, value) => { counts.set += 1; map.set(key, value); },
  };
}

function jiraFake(issues, projects = {}) {
  const calls = [];
  const requestJira = async (path) => {
    calls.push(path);
    const issueMatch = /^\/rest\/api\/3\/issue\/([^?]+)/.exec(path);
    if (issueMatch) {
      const issue = issues[decodeURIComponent(issueMatch[1])];
      if (!issue) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => issue };
    }
    const projectMatch = /^\/rest\/api\/3\/project\/([^?]+)/.exec(path);
    if (projectMatch) {
      const project = projects[decodeURIComponent(projectMatch[1])];
      if (!project) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => project };
    }
    if (path === '/rest/api/3/serverInfo') return { ok: true, status: 200, json: async () => ({ cloudId: CLOUD }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { requestJira, calls };
}

function twgFake(handlers) {
  const calls = [];
  const requestTeamworkGraph = async (query, variables, operationName) => {
    calls.push({ query, variables, operationName });
    const handler = handlers[operationName];
    if (!handler) throw new Error(`unexpected operation ${operationName}`);
    const value = typeof handler === 'function' ? await handler(variables, query) : handler;
    const body = typeof value === 'string' ? value : JSON.stringify(value);
    return { ok: true, status: 200, text: async () => body };
  };
  return { requestTeamworkGraph, calls };
}

const edges = (nodes) => ({ edges: nodes.map((node) => ({ node })) });

test('happy path reads owner, teams and goals with curated durga_ queries', async () => {
  const kvs = kvsStore();
  const jira = jiraFake({
    'D-101': {
      id: '10001', key: 'D-101',
      fields: { labels: ['durga', 'run-1'], assignee: { accountId: 'acc-1', displayName: 'Asha Rao' }, project: { key: 'D', name: 'Demo' } },
    },
    'D-102': {
      id: '10002', key: 'D-102',
      fields: { labels: [], assignee: { accountId: 'acc-2', displayName: 'Ben' }, project: { key: 'D', name: 'Demo' } },
    },
  });
  let fallbackCalled = false;
  const twg = twgFake({
    durga_userTeams: (variables) => {
      assert.equal(variables.userId, 'ari:cloud:identity::user/acc-1');
      return { data: { atlassianUserInTeams: edges([{ id: 'team-1', displayName: 'Storefront' }]) } };
    },
    durga_workItemGoals: (variables) => {
      if (variables.id === 'ari:cloud:jira:cloud-1:issue/10001') {
        return { data: { jiraWorkItemGoals: edges([{ id: 'goal-1', name: 'Make search forgiving', url: 'https://example.com/goal-1' }]) } };
      }
      return { data: { jiraWorkItemGoals: edges([]) } };
    },
    durga_userGoalsAndProjects: () => { fallbackCalled = true; return { data: { atlassianUserGoalsAndProjects: edges([]) } }; },
  });
  const contextFor = graph.create({ requestTeamworkGraph: twg.requestTeamworkGraph, requestJira: jira.requestJira, kvs });
  const result = await contextFor({ issueKeys: ['D-101', 'D-102'], accountId: 'acc-9', cloudId: CLOUD });
  assert.deepEqual(result, {
    owner: { accountId: 'acc-1', name: 'Asha Rao' },
    teams: [{ id: 'team-1', name: 'Storefront' }],
    goals: [{ id: 'goal-1', name: 'Make search forgiving', url: 'https://example.com/goal-1' }],
    available: true,
    reason: null,
  });
  assert.equal(fallbackCalled, false, 'issue goals exist, so owner goals are not queried');
  assert.deepEqual(twg.calls.map((call) => call.operationName), ['durga_userTeams', 'durga_workItemGoals', 'durga_workItemGoals']);
  for (const call of twg.calls) assert.match(call.operationName, /^durga_/);
  assert.ok(twg.calls.every((call) => /^query durga_[A-Za-z0-9_]+\(/.test(call.query)), 'operation names are durga_<operation>');
  assert.ok(jira.calls.some((path) => path.startsWith('/rest/api/3/issue/D-101')));
});

test('owner falls back to the project lead when the Durga work item has no assignee', async () => {
  const kvs = kvsStore();
  const jira = jiraFake({
    'D-201': {
      id: '20001', key: 'D-201',
      fields: { labels: ['durga'], assignee: null, project: { key: 'OPS', lead: null } },
    },
  }, { OPS: { key: 'OPS', lead: { accountId: 'lead-1', displayName: 'Mira Sen' } } });
  const twg = twgFake({
    durga_userTeams: { data: { atlassianUserInTeams: edges([]) } },
    durga_workItemGoals: { data: { jiraWorkItemGoals: edges([]) } },
    durga_userGoalsAndProjects: { data: { atlassianUserGoalsAndProjects: edges([]) } },
  });
  const contextFor = graph.create({ requestTeamworkGraph: twg.requestTeamworkGraph, requestJira: jira.requestJira, kvs });
  const result = await contextFor({ issueKeys: ['D-201'], accountId: 'asker', cloudId: CLOUD });
  assert.deepEqual(result.owner, { accountId: 'lead-1', name: 'Mira Sen' });
  assert.ok(jira.calls.includes('/rest/api/3/project/OPS'));
  assert.equal(twg.calls.find((call) => call.operationName === 'durga_userTeams').variables.userId, 'ari:cloud:identity::user/lead-1');
});

test('no goals on the issue falls back to the owner goals with owner and contributor roles', async () => {
  const kvs = kvsStore();
  const jira = jiraFake({
    'D-301': {
      id: '30001', key: 'D-301',
      fields: { labels: ['durga'], assignee: { accountId: 'acc-3', displayName: 'Inez' }, project: { key: 'D' } },
    },
  });
  const twg = twgFake({
    durga_userTeams: { data: { atlassianUserInTeams: edges([{ id: 't1', displayName: 'Support' }]) } },
    durga_workItemGoals: { data: { jiraWorkItemGoals: edges([]) } },
    durga_userGoalsAndProjects: (variables, query) => {
      assert.equal(variables.userId, 'ari:cloud:identity::user/acc-3');
      assert.match(query, /roles:\s*\[OWNS\]/);
      return {
        data: {
          atlassianUserGoalsAndProjects: edges([
            { __typename: 'AtlassianProject', id: 'proj-1', name: 'Storefront' },
            { __typename: 'AtlassianGoal', id: 'og-1', name: 'Faster replies', url: 'https://example.com/goals/1' },
            { __typename: 'AtlassianGoal', id: 'og-2', name: 'Clean basket', url: null },
          ]),
        },
      };
    },
  });
  const contextFor = graph.create({ requestTeamworkGraph: twg.requestTeamworkGraph, requestJira: jira.requestJira, kvs });
  const result = await contextFor({ issueKeys: ['D-301'], accountId: 'asker', cloudId: CLOUD });
  assert.equal(result.available, true);
  assert.deepEqual(result.goals, [
    { id: 'og-1', name: 'Faster replies', url: 'https://example.com/goals/1' },
    { id: 'og-2', name: 'Clean basket', url: null },
  ]);
  assert.equal(twg.calls.some((call) => call.operationName === 'durga_userGoalsAndProjects'), true);
});

test('a GraphQL error gives available false with a plain reason, never throws', async () => {
  const kvs = kvsStore();
  const jira = jiraFake({
    'D-401': {
      id: '40001', key: 'D-401',
      fields: { labels: ['durga'], assignee: { accountId: 'acc-4', displayName: 'Sam' }, project: { key: 'D' } },
    },
  });
  const twg = twgFake({
    durga_userTeams: () => ({
      errors: [{ message: 'Missing scope: read:graph:team:atlassian', extensions: { code: 'FORBIDDEN' } }],
    }),
  });
  const contextFor = graph.create({ requestTeamworkGraph: twg.requestTeamworkGraph, requestJira: jira.requestJira, kvs });
  const result = await contextFor({ issueKeys: ['D-401'], accountId: 'asker', cloudId: CLOUD });
  assert.equal(result.available, false);
  assert.equal(typeof result.reason, 'string');
  assert.match(result.reason, /Teamwork Graph/);
  assert.deepEqual(result.teams, []);
  assert.deepEqual(result.goals, []);
  for (const value of Object.values(result)) {
    if (typeof value === 'string') assert.doesNotMatch(value, /read:graph:team/);
  }
});

test('a thrown network error also gives available false, never throws', async () => {
  const kvs = kvsStore();
  const jira = jiraFake({
    'D-402': {
      id: '40002', key: 'D-402',
      fields: { labels: ['durga'], assignee: { accountId: 'acc-4', displayName: 'Sam' }, project: { key: 'D' } },
    },
  });
  const contextFor = graph.create({
    requestTeamworkGraph: async () => { throw new Error('fetch failed timeout'); },
    requestJira: jira.requestJira,
    kvs,
  });
  const result = await contextFor({ issueKeys: ['D-402'], accountId: 'asker', cloudId: CLOUD });
  assert.equal(result.available, false);
  assert.match(result.reason, /Teamwork Graph/);
  assert.deepEqual(result.teams, []);
  assert.deepEqual(result.goals, []);
});

test('caps owner, team and goal lists at five and ignores bad issue keys', async () => {
  const kvs = kvsStore();
  const jira = jiraFake({
    'D-501': {
      id: '50001', key: 'D-501',
      fields: { labels: ['durga'], assignee: { accountId: 'acc-5', displayName: 'Lea' }, project: { key: 'D' } },
    },
  });
  const twg = twgFake({
    durga_userTeams: { data: { atlassianUserInTeams: edges(Array.from({ length: 7 }, (_, i) => ({ id: `t-${i}`, displayName: `Team ${i}` }))) } },
    durga_workItemGoals: { data: { jiraWorkItemGoals: edges(Array.from({ length: 7 }, (_, i) => ({ id: `g-${i}`, name: `Goal ${i}`, url: `https://example.com/${i}` }))) } },
  });
  const contextFor = graph.create({ requestTeamworkGraph: twg.requestTeamworkGraph, requestJira: jira.requestJira, kvs });
  const result = await contextFor({ issueKeys: ['../bad', 'D-501', 'not a key'], accountId: 'asker', cloudId: CLOUD });
  assert.equal(result.owner.name, 'Lea');
  assert.equal(result.teams.length, 5);
  assert.equal(result.goals.length, 5);
  assert.equal(jira.calls.length, 1);
});

test('the result is cached for 30 minutes per issue set in kvs', async () => {
  let now = 1_000_000_000;
  const kvs = kvsStore();
  const jira = jiraFake({
    'D-601': { id: '60001', key: 'D-601', fields: { labels: ['durga'], assignee: { accountId: 'acc-6', displayName: 'Ravi' }, project: { key: 'D' } } },
    'D-602': { id: '60002', key: 'D-602', fields: { labels: [], assignee: null, project: { key: 'D' } } },
  });
  const twg = twgFake({
    durga_userTeams: { data: { atlassianUserInTeams: edges([{ id: 't1', displayName: 'Core' }]) } },
    durga_workItemGoals: { data: { jiraWorkItemGoals: edges([]) } },
    durga_userGoalsAndProjects: { data: { atlassianUserGoalsAndProjects: edges([{ __typename: 'AtlassianGoal', id: 'g1', name: 'Ship fast', url: null }]) } },
  });
  const contextFor = graph.create({
    requestTeamworkGraph: twg.requestTeamworkGraph,
    requestJira: jira.requestJira,
    kvs,
    now: () => now,
  });
  const first = await contextFor({ issueKeys: ['D-601', 'D-602'], accountId: 'asker', cloudId: CLOUD });
  const callsAfterFirst = twg.calls.length;
  assert.ok(callsAfterFirst > 0);
  assert.equal(kvs.counts.set, 1);

  // Same issue set in another order is a cache hit, with no extra Jira or graph calls.
  const second = await contextFor({ issueKeys: ['D-602', 'D-601'], accountId: 'asker', cloudId: CLOUD });
  assert.deepEqual(second, first);
  assert.equal(twg.calls.length, callsAfterFirst);
  assert.equal(jira.calls.length, 2);
  assert.equal(kvs.counts.set, 1);

  // After 30 minutes it is read again.
  now += graph.CACHE_TTL_MS + 1;
  await contextFor({ issueKeys: ['D-601', 'D-602'], accountId: 'asker', cloudId: CLOUD });
  assert.ok(twg.calls.length > callsAfterFirst);
  assert.equal(kvs.counts.set, 2);
});

test('never logs names or ticket text', async () => {
  const original = console.log;
  let logged = false;
  console.log = () => { logged = true; };
  try {
    const kvs = kvsStore();
    const jira = jiraFake({
      'D-701': { id: '70001', key: 'D-701', fields: { labels: ['durga'], assignee: { accountId: 'acc-7', displayName: 'Secret Name' }, project: { key: 'D' } } },
    });
    const twg = twgFake({
      durga_userTeams: { data: { atlassianUserInTeams: edges([]) } },
      durga_workItemGoals: { errors: [{ message: 'Secret ticket text broke' }] },
    });
    const contextFor = graph.create({ requestTeamworkGraph: twg.requestTeamworkGraph, requestJira: jira.requestJira, kvs });
    const result = await contextFor({ issueKeys: ['D-701'], accountId: 'asker', cloudId: CLOUD });
    assert.equal(result.available, false);
    assert.equal(logged, false);
  } finally {
    console.log = original;
  }
});


test('a refused goals fallback keeps the owner and teams and is not an outage', async () => {
  const jira = jiraFake({
    'D-401': { id: '40001', key: 'D-401', fields: { labels: ['durga'], assignee: { accountId: 'acc-4', displayName: 'Oren' }, project: { key: 'D' } } },
  });
  const twg = twgFake({
    durga_userTeams: { data: { atlassianUserInTeams: edges([{ id: 't1', displayName: 'Support' }]) } },
    durga_workItemGoals: { data: { jiraWorkItemGoals: edges([]) } },
    durga_userGoalsAndProjects: { errors: [{ message: 'An operation is not implemented: In evaluation not implemented yet', extensions: { errorType: 'OperationNotSupported' } }] },
  });
  const contextFor = graph.create({ requestTeamworkGraph: twg.requestTeamworkGraph, requestJira: jira.requestJira, kvs: kvsStore() });
  const result = await contextFor({ issueKeys: ['D-401'], accountId: 'asker', cloudId: CLOUD });
  assert.equal(result.available, true);
  assert.deepEqual(result.owner, { accountId: 'acc-4', name: 'Oren' });
  assert.equal(result.teams.length, 1);
  assert.deepEqual(result.goals, []);
});
