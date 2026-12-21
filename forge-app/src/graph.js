// Owner, team and goal behind a problem, read as the person through Teamwork Graph.
// Curated queries only, with operation names shaped durga_<operation>. Cache is
// per issue set for 30 minutes in kvs. Nothing here logs ticket text or names.
const CACHE_TTL_MS = 30 * 60 * 1000;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,15}-\d{1,9}$/;
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,15}$/;

const TEAMS_QUERY = `query durga_userTeams($userId: ID!) {
  atlassianUserInTeams(userId: $userId, first: 5) {
    edges {
      node {
        ... on AtlassianTeam { id displayName }
      }
    }
  }
}`;

const WORK_ITEM_GOALS_QUERY = `query durga_workItemGoals($id: ID!) {
  jiraWorkItemGoals(id: $id, first: 5) {
    edges {
      node {
        ... on AtlassianGoal { id name url }
      }
    }
  }
}`;

const USER_GOALS_QUERY = `query durga_userGoalsAndProjects($userId: ID!) {
  atlassianUserGoalsAndProjects(userId: $userId, roles: [OWNS], first: 5) {
    edges {
      node {
        __typename
        ... on AtlassianGoal { id name url }
      }
    }
  }
}`;

class TwgError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'TwgError';
    this.code = code || 'TWG_ERROR';
  }
}

function defaultDeps() {
  const api = require('@forge/api');
  const { kvs } = require('@forge/kvs');
  return {
    requestTeamworkGraph: (query, variables, operationName, headers) =>
      api.asUser().requestTeamworkGraph(query, variables, operationName, null, headers || {}),
    requestJira: (path, init) =>
      api.asUser().requestJira(api.assumeTrustedRoute(path), {
        headers: { Accept: 'application/json' },
        ...(init || {}),
      }),
    kvs,
  };
}

const UNKNOWN = { owner: null, teams: [], goals: [], available: true, reason: null };

function plainReason(error) {
  const message = String(error && error.message ? error.message : error || '');
  const code = String(error && error.code ? error.code : '');
  if (/scope|permission|forbidden|unauthori[sz]ed|not allowlisted|not implemented/i.test(message) || /FORBIDDEN|UNAUTHORIZED|SCOPE/i.test(code)) {
    return 'Teamwork Graph is not available here. A required permission may be missing.';
  }
  if (/timeout|fetch failed|network|unavailable|50[234]/i.test(message)) {
    return 'Teamwork Graph is not available right now. Please try again later.';
  }
  return 'Teamwork Graph did not answer, so team and goal context is unavailable right now.';
}

async function twgGraphQL(deps, query, variables, operationName) {
  let response;
  try {
    response = await deps.requestTeamworkGraph(query, variables, operationName, null, {});
  } catch (error) {
    throw new TwgError(error && error.message ? error.message : 'Teamwork Graph request failed.');
  }
  if (!response) throw new TwgError('Teamwork Graph returned nothing.');
  let json;
  try {
    if (typeof response.text === 'function') {
      const text = await response.text();
      json = JSON.parse(text);
    } else if (typeof response.json === 'function') {
      json = await response.json();
    } else {
      json = response;
    }
  } catch {
    throw new TwgError('Teamwork Graph returned non-JSON.');
  }
  if (json && Array.isArray(json.errors) && json.errors.length) {
    const first = json.errors[0] || {};
    const extensions = first.extensions || {};
    throw new TwgError(first.message || 'Teamwork Graph error.', extensions.code || extensions.classification || 'TWG_ERROR');
  }
  if (response.ok === false) throw new TwgError(`Teamwork Graph returned ${response.status || 'an error'}.`);
  return (json && json.data) || {};
}

async function jiraJson(deps, path) {
  try {
    const response = await deps.requestJira(path);
    if (!response || !response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function edgeNodes(connection) {
  if (!connection || !Array.isArray(connection.edges)) return [];
  return connection.edges.map((edge) => edge && edge.node).filter((node) => node && typeof node === 'object');
}

function cleanName(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function mapTeams(connection) {
  const out = [];
  const seen = new Set();
  for (const node of edgeNodes(connection)) {
    const id = node.id != null ? String(node.id) : '';
    const name = cleanName(node.displayName || node.name);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
    if (out.length === 5) break;
  }
  return out;
}

function goalOf(node) {
  if (!node || typeof node !== 'object') return null;
  const id = node.id != null ? String(node.id) : '';
  const name = cleanName(node.name);
  if (!id || !name) return null;
  return { id, name, url: typeof node.url === 'string' && node.url.trim() ? node.url.trim() : null };
}

function mapGoals(connection, goalsOnly = false) {
  const out = [];
  const seen = new Set();
  for (const node of edgeNodes(connection)) {
    if (goalsOnly && node.__typename && node.__typename !== 'AtlassianGoal') continue;
    const goal = goalOf(node);
    if (!goal || seen.has(goal.id)) continue;
    seen.add(goal.id);
    out.push(goal);
    if (out.length === 5) break;
  }
  return out;
}

function normalizeResult(value) {
  if (!value || typeof value !== 'object') return { ...UNKNOWN };
  const owner = value.owner && typeof value.owner.accountId === 'string' && typeof value.owner.name === 'string'
    ? { accountId: value.owner.accountId, name: value.owner.name }
    : null;
  const teams = Array.isArray(value.teams)
    ? value.teams
      .filter((team) => team && typeof team.id === 'string' && typeof team.name === 'string')
      .slice(0, 5)
      .map((team) => ({ id: team.id, name: team.name }))
    : [];
  const goals = Array.isArray(value.goals)
    ? value.goals
      .filter((goal) => goal && typeof goal.id === 'string' && typeof goal.name === 'string')
      .slice(0, 5)
      .map((goal) => ({ id: goal.id, name: goal.name, url: typeof goal.url === 'string' ? goal.url : null }))
    : [];
  const available = value.available === true;
  const reason = typeof value.reason === 'string' ? value.reason : null;
  return { owner, teams, goals, available, reason };
}

/** Build contextFor around fake or real Teamwork Graph, Jira and kvs. */
function create(overrides = {}) {
  let defaults = null;
  const depsFor = () => {
    if (overrides.requestTeamworkGraph && overrides.requestJira && overrides.kvs) {
      return { now: Date.now, ...overrides };
    }
    if (!defaults) defaults = defaultDeps();
    return { now: Date.now, ...defaults, ...overrides };
  };

  return async function contextFor(input) {
    const args = input && typeof input === 'object' ? input : {};
    const accountId = typeof args.accountId === 'string' && args.accountId ? args.accountId : null;
    const cloudId = typeof args.cloudId === 'string' && args.cloudId ? args.cloudId : null;
    const rawKeys = Array.isArray(args.issueKeys) ? args.issueKeys : [];
    const keys = [...new Set(rawKeys.filter((key) => typeof key === 'string' && ISSUE_KEY.test(key)))];
    if (!keys.length) return { owner: null, teams: [], goals: [], available: true, reason: null };

    const deps = depsFor();
    const kvs = deps.kvs;
    const now = typeof deps.now === 'function' ? deps.now() : Date.now();
    const cacheKey = `durga:graph:v2:${cloudId || 'site'}:${accountId || 'person'}:${[...keys].sort().join('.')}`;

    if (kvs) {
      try {
        const stored = await kvs.get(cacheKey);
        if (stored && typeof stored === 'object' && typeof stored.at === 'number' && now - stored.at >= 0 && now - stored.at < CACHE_TTL_MS) {
          return normalizeResult(stored.value);
        }
      } catch { /* cache misses are not fatal */ }
    }

    let owner = null;
    let teams = [];
    let goals = [];
    let available = true;
    let reason = null;

    try {
      const details = [];
      for (const key of keys) {
        const issue = await jiraJson(deps, `/rest/api/3/issue/${encodeURIComponent(key)}?fields=summary,assignee,project,labels`);
        details.push({ key, issue });
      }

      const durgaItem = details.find((item) => {
        const labels = item.issue && item.issue.fields && item.issue.fields.labels;
        return Array.isArray(labels) && labels.includes('durga');
      }) || details.find((item) => item.issue) || null;

      if (durgaItem && durgaItem.issue) {
        const fields = durgaItem.issue.fields || {};
        const assignee = fields.assignee;
        if (assignee && assignee.accountId) {
          owner = {
            accountId: String(assignee.accountId),
            name: cleanName(assignee.displayName) || String(assignee.accountId),
          };
        } else {
          let lead = fields.project && fields.project.lead;
          const projectKey = fields.project && fields.project.key;
          if ((!lead || !lead.accountId) && typeof projectKey === 'string' && PROJECT_KEY.test(projectKey)) {
            const project = await jiraJson(deps, `/rest/api/3/project/${encodeURIComponent(projectKey)}`);
            lead = (project && project.lead) || lead;
          }
          if (lead && lead.accountId) {
            owner = {
              accountId: String(lead.accountId),
              name: cleanName(lead.displayName) || String(lead.accountId),
            };
          }
        }
      }

      if (owner) {
        const userId = `ari:cloud:identity::user/${owner.accountId}`;
        const data = await twgGraphQL(deps, TEAMS_QUERY, { userId }, 'durga_userTeams');
        teams = mapTeams(data.atlassianUserInTeams);
      }

      let siteCloudId = cloudId;
      if (!siteCloudId) {
        const info = await jiraJson(deps, '/rest/api/3/serverInfo');
        if (info && typeof info.cloudId === 'string' && info.cloudId) siteCloudId = info.cloudId;
      }

      if (siteCloudId) {
        for (const item of details) {
          if (!item.issue) continue;
          const issueId = item.issue.id != null ? String(item.issue.id) : (item.issue.key ? String(item.issue.key) : item.key);
          const ari = `ari:cloud:jira:${siteCloudId}:issue/${issueId}`;
          const data = await twgGraphQL(deps, WORK_ITEM_GOALS_QUERY, { id: ari }, 'durga_workItemGoals');
          goals.push(...mapGoals(data.jiraWorkItemGoals));
          goals = goals.filter((goal, index, all) => all.findIndex((other) => other.id === goal.id) === index).slice(0, 5);
        }
      }

      if (!goals.length && owner) {
        // Only a fallback: the owner's own goals. Teamwork Graph has refused list filters here
        // ("In evaluation not implemented yet"), so a failure leaves goals empty instead of hiding the owner and teams.
        try {
          const userId = `ari:cloud:identity::user/${owner.accountId}`;
          const data = await twgGraphQL(deps, USER_GOALS_QUERY, { userId }, 'durga_userGoalsAndProjects');
          goals = mapGoals(data.atlassianUserGoalsAndProjects, true);
        } catch (error) {
          console.warn('Teamwork Graph goals fallback failed', String(error && error.code || ''), String(error && error.message || '').slice(0, 160));
        }
      }
    } catch (error) {
      // Only the error's code and the start of its message: never names, keys or ticket text.
      console.warn('Teamwork Graph failed', String(error && error.code || ''), String(error && error.message || '').slice(0, 160));
      available = false;
      reason = plainReason(error);
    }

    const result = { owner, teams, goals, available, reason };
    // A failure is not kept, so the next look tries again.
    if (kvs && available) {
      try { await kvs.set(cacheKey, { at: now, value: result }); } catch { /* cache writes are not fatal */ }
    }
    return result;
  };
}

let fallbackContextFor = null;
const contextFor = (input) => {
  if (!fallbackContextFor) fallbackContextFor = create();
  return fallbackContextFor(input);
};

module.exports = { contextFor, create, CACHE_TTL_MS, TEAMS_QUERY, WORK_ITEM_GOALS_QUERY, USER_GOALS_QUERY };
