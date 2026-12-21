// Every Jira call the app makes for a run. All as the app, and only with the permissions in the manifest.
const { asApp, route, assumeTrustedRoute } = require('@forge/api');
const { handbook, publish } = require('./page');
const { kvs } = require('@forge/kvs');

async function call(what, path, method, body) {
  const r = await asApp().requestJira(path, { method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!r.ok) throw new Error(`${what} failed (${r.status}).`); // the reply can quote customer text, so it is not logged
  return r.status === 204 ? null : r.json().catch(() => null);
}
const t = (s, strong) => ({ type: 'text', text: String(s).slice(0, 4000) || ' ', ...(strong ? { marks: [{ type: 'strong' }] } : {}) });
const p = (...c) => ({ type: 'paragraph', content: c });
const list = (items) => ({ type: 'bulletList', content: items.map((c) => ({ type: 'listItem', content: [p(...c)] })) });
function describe({ spec, complaints }) {
  const content = [p(t(spec.summary || spec.title)), { type: 'heading', attrs: { level: 3 }, content: [t('What must be true')] }, list(spec.requirements.map((r) => [t(`${r.id}: `, true), t(`when ${r.when}, ${r.then}`)]))];
  if (spec.notDoing && spec.notDoing.length) content.push({ type: 'heading', attrs: { level: 3 }, content: [t('Not in this change')] }, list(spec.notDoing.map((x) => [t(x)])));
  content.push(p(t(`Asked for in ${complaints.map((c) => c.issueKey).join(', ')}. Written by Durga.`)));
  return { type: 'doc', version: 1, content };
}
/** The project for Durga's own work items: the one chosen in Setup, or the project of the first request. */
async function project(complaints) { return (await kvs.get('project')) || complaints[0].issueKey.split('-')[0]; }
const site = async (key) => ({ issueKey: key, url: `${(await call('Reading the site', route`/rest/api/3/serverInfo`, 'GET')).baseUrl}/browse/${key}` });

async function createIssue(data, mark) {
  const key = await project(data.complaints);
  const { issueTypes = [] } = await call('Reading the project', route`/rest/api/3/project/${key}`, 'GET');
  const usable = issueTypes.filter((x) => !x.subtask), type = ['Bug', 'Task', 'Story'].map((n) => usable.find((x) => x.name === n)).find(Boolean) || usable[0];
  if (!type) throw new Error('This project has no usable work type.');
  const made = await call('Creating the work item', route`/rest/api/3/issue`, 'POST', { fields: { project: { key }, issuetype: { id: type.id }, summary: data.title, labels: ['durga', mark], description: describe(data) } });
  for (const c of data.complaints) {
    // A missing link is a pity, not a reason to stop.
    await call('Linking the request', route`/rest/api/3/issueLink`, 'POST', { type: { name: 'Relates' }, inwardIssue: { key: made.key }, outwardIssue: { key: c.issueKey } }).catch((e) => console.warn(e.message));
  }
  return site(made.key);
}
async function findIssue(mark) {
  const r = await call('Looking for the work item', route`/rest/api/3/search/jql?jql=${`labels = "${mark}"`}&fields=key&maxResults=1`, 'GET');
  return r.issues && r.issues[0] ? site(r.issues[0].key) : null;
}
async function reply(issueKey, body) { await call('Replying to the customer', route`/rest/servicedeskapi/request/${issueKey}/comment`, 'POST', { body, public: true }); return { ok: true }; }
async function findReply(issueKey, body) {
  for (let start = 0; start < 500; start += 50) {
    const r = await call('Reading the replies', route`/rest/servicedeskapi/request/${issueKey}/comment?public=true&internal=false&start=${start}&limit=50`, 'GET');
    if (r.values.some((c) => c.body === body)) return { ok: true };
    if (r.isLastPage || !r.values.length) return null;
  }
  return null;
}
/** The handbook lives in the space chosen in Setup, or else in the first shared space. `publish` builds its paths only from IDs Confluence gave us. */
async function publishHandbook(data) {
  const requestConfluence = (path, o) => asApp().requestConfluence(assumeTrustedRoute(path), o);
  let spaceId = await kvs.get('space');
  if (!spaceId) {
    const r = await asApp().requestConfluence(route`/wiki/api/v2/spaces?type=global&status=current&limit=1`, { headers: { Accept: 'application/json' } });
    spaceId = r.ok ? (await r.json()).results?.[0]?.id : null;
    if (!/^\d+$/.test(String(spaceId))) throw new Error('Durga found no shared Confluence space.');
    await kvs.set('space', spaceId);
  }
  const page = await publish({ requestConfluence, kvs, spaceId, page: handbook(data) });
  return { ok: true, id: String(page.id) };
}
module.exports = { createIssue, findIssue, reply, findReply, describe, publishHandbook };
