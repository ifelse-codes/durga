// The one resolver the dashboard and the ticket panel call. Its keys are exactly
// the keys of Api in contracts/api.ts. Each entry names the fields it accepts;
// anything else is dropped, and a field of the wrong type is refused in plain
// words before the front door is called. The front door decides who is calling,
// so no account id is ever passed on.
const forgeResolver = require('@forge/resolver');
const Resolver = forgeResolver.default || forgeResolver;
const front = require('./front');
const { addSampleData } = require('./sample');

/** Calls that the app does itself, here in Atlassian, instead of the front door. Each checks who is asking first. */
function local() {
  const { asApp, asUser, route, assumeTrustedRoute } = require('@forge/api');
  const { kvs } = require('@forge/kvs');
  // The sample requests only ever use digit IDs in their paths, so these routes cannot be steered elsewhere.
  const call = async (path, method, body) => {
    const r = await asApp().requestJira(assumeTrustedRoute(path), { method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!r.ok) throw new Error(`Jira refused a sample request step (${r.status}).`);
    return r.json();
  };
  const isAdmin = async () => {
    const r = await asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, { headers: { Accept: 'application/json' } });
    return r.ok && (await r.json())?.permissions?.ADMINISTER?.havePermission === true;
  };
  return {
    addSampleData: async () => {
      if (!(await isAdmin())) return { ok: false, error: { code: 'not-allowed', message: 'Only a Jira admin can add sample data.' } };
      try { const r = await addSampleData({ call, kvs }); return { ok: true, data: { complaints: r.complaints } }; } catch (e) { return { ok: false, error: { code: 'failed', message: e.message } }; }
    },
  };
}

const isText = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 500;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,15}-\d{1,9}$/;

/** The ticket keys of a run, in the same order as the front door's ticket list. */
function ticketKeys(run) {
  const keys = [];
  const add = (value) => {
    if (typeof value === 'string' && ISSUE_KEY.test(value) && !keys.includes(value)) keys.push(value);
  };
  if (run && Array.isArray(run.complaints)) {
    for (const complaint of run.complaints) add(complaint && complaint.issueKey);
  }
  if (run) add(run.issueKey);
  if (run && Array.isArray(run.tickets)) {
    for (const key of run.tickets) add(key);
  }
  return keys;
}

/** The cloud id of the site this invocation runs in. */
function cloudIdFor(context) {
  if (context && typeof context.cloudId === 'string' && context.cloudId) return context.cloudId;
  try {
    const { getAppContext } = require('@forge/api');
    const app = getAppContext();
    const contexts = app && app.installation && Array.isArray(app.installation.contexts) ? app.installation.contexts : [];
    const found = contexts.find((item) => item && typeof item.cloudId === 'string' && item.cloudId);
    return found ? found.cloudId : null;
  } catch {
    return null;
  }
}

// A field rule knows whether a value is acceptable and how to say so plainly.
const RULES = {
  runId: { ok: isText, plain: 'A run id must be given as text.' },
  cardId: { ok: isText, plain: 'A card id must be given as text.' },
  choiceId: { ok: isText, plain: 'A choice id must be given as text.' },
  commit: { ok: (v) => v === null || isText(v), plain: 'The commit must be a hash or null.' },
};

// Every key of Api, and the fields it takes. An empty object takes no fields.
const API = {
  getOverview: {},
  getRun: { runId: 'runId' },
  listRuns: {},
  getRecordedRun: {},
  answerCard: { cardId: 'cardId', choiceId: 'choiceId', commit: 'commit' },
  stopRun: { runId: 'runId' },
  breakIt: { runId: 'runId' },
  resume: { runId: 'runId' },
  badRelease: { runId: 'runId' },
  getMemory: {},
  getWhy: { runId: 'runId' },
  getContext: { runId: 'runId' },
  getCosts: {},
  getSetup: {},
  addSampleData: {},
  startRun: {},
};

/** Check and trim a payload for one Api key. Returns { value } or { error }. */
function clean(name, payload) {
  if (payload === undefined || payload === null) payload = {};
  if (typeof payload !== 'object' || Array.isArray(payload)) {
    return { error: 'The request was not understood.' };
  }
  const spec = API[name];
  const value = {};
  for (const [field, ruleName] of Object.entries(spec)) {
    const rule = RULES[ruleName];
    const given = Object.prototype.hasOwnProperty.call(payload, field) ? payload[field] : undefined;
    if (!rule.ok(given)) return { error: rule.plain };
    value[field] = given;
  }
  return { value };
}

const refusal = (message) => ({ ok: false, error: { code: 'bad-request', message } });

/** Build the resolver table around a front-door function (the real one by default). */
function create(ask = front.ask, mine = null, deps = {}) {
  const mapContext = async (value, request) => {
    // Ask the front door first: a person who cannot see the run gets the same hidden answer.
    const runReply = await ask('getRun', { runId: value.runId });
    if (!runReply || runReply.ok !== true) return runReply;
    const run = runReply.data;
    if (!run || typeof run !== 'object') {
      return { ok: false, error: { code: 'not-found', message: 'That run is not here.' } };
    }
    const context = request && request.context && typeof request.context === 'object' ? request.context : {};
    const accountId = typeof context.accountId === 'string' && context.accountId ? context.accountId : null;
    const cloudId = cloudIdFor(context);
    const args = { issueKeys: ticketKeys(run), accountId };
    if (cloudId) args.cloudId = cloudId;
    try {
      const contextFor = deps.contextFor || require('./graph').contextFor;
      return { ok: true, data: await contextFor(args) };
    } catch {
      return { ok: false, error: { code: 'context-failed', message: 'Durga could not read the owner, team and goal for this run.' } };
    }
  };
  const calls = {};
  for (const name of Object.keys(API)) {
    calls[name] = async (request) => {
      const payload = request && typeof request === 'object' ? request.payload : undefined;
      const checked = clean(name, payload);
      if (checked.error) return refusal(checked.error);
      if (mine && Object.prototype.hasOwnProperty.call(mine, name)) return mine[name](checked.value, request);
      if (name === 'getContext') return mapContext(checked.value, request);
      return ask(name, checked.value);
    };
  }
  const resolver = new Resolver();
  for (const [name, fn] of Object.entries(calls)) resolver.define(name, fn);
  return { calls, handler: resolver.getDefinitions() };
}

const built = create(front.ask, { addSampleData: (...a) => local().addSampleData(...a) });

module.exports = { ...built, create, clean, API, RULES };
