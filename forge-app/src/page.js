// The Durga company handbook, written as a Confluence page. Everything shown comes from the run data and the memory,
// so every value is escaped and only https links become clickable.
'use strict';

const isHttps = (url) => { try { return new URL(String(url)).protocol === 'https:'; } catch { return false; } };
const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const anchor = (url, label) => `<a href="${escape(url)}">${escape(label)}</a>`;
const list = (items) => items.length ? `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : '';

function httpsLinksOf(run) {
  const links = [];
  if (run.pullRequestUrl && isHttps(run.pullRequestUrl)) links.push({ url: run.pullRequestUrl, label: 'Pull request' });
  for (const p of run.proofs || []) if (p.workshopUrl && isHttps(p.workshopUrl)) links.push({ url: p.workshopUrl, label: 'Proof' });
  for (const l of run.links || []) if (l && isHttps(l.url)) links.push({ url: l.url, label: l.label });
  return links;
}
const runLinks = (run) => httpsLinksOf(run).map((l) => anchor(l.url, l.label)).join(' ');
const entryLinks = (entry) => (entry.links || []).filter((l) => l && isHttps(l.url)).map((l) => anchor(l.url, l.label)).join(' ');

function shippedItems(runs) {
  return runs.filter((r) => r.releases && r.releases.length > 0).map((r) => {
    const links = runLinks(r);
    return `Run ${r.number}: ${escape(r.title)}${links ? ` &mdash; ${links}` : ''}`;
  });
}

function gotWrongItems(runs) {
  const items = [];
  for (const r of runs) {
    for (const rel of r.releases || []) {
      if (rel.undoneAt) items.push(`Run ${r.number} was undone: ${escape(rel.undoReason || 'no reason given')}.`);
    }
    if (r.status === 'blocked') items.push(`Run ${r.number} got stuck: ${escape(r.blockedReason || 'no reason given')}.`);
    for (const p of r.proofs || []) {
      if (p.verdict !== 'passed') {
        const bad = p.checks.filter((c) => c.verdict !== 'passed').map((c) => c.what).join('; ');
        items.push(`Run ${r.number}, try ${p.attempt}: ${p.verdict === 'not_proven' ? 'the proof was not proven' : bad ? `the proof failed: ${escape(bad)}` : 'the proof failed'}.`);
      }
    }
  }
  return items;
}

function entryItem(e) {
  const links = entryLinks(e);
  return `<strong>${escape(e.title)}</strong> &mdash; ${escape(e.body)}${links ? ` ${links}` : ''}`;
}

/** The whole handbook in Confluence storage format (XHTML). */
function handbook({ entries, runs, updatedAt }) {
  const entriesList = entries || [];
  const runsList = runs || [];
  const decisions = entriesList.filter((e) => e.kind === 'decision').map(entryItem);
  const lessons = entriesList.filter((e) => e.kind === 'lesson').map(entryItem);
  const shipped = shippedItems(runsList);
  const wrong = gotWrongItems(runsList);

  const body = [
    '<h1>What Durga has shipped</h1>',
    shipped.length ? list(shipped) : '<p>Nothing has shipped yet.</p>',
    '<h1>Decisions</h1>',
    decisions.length ? list(decisions) : '<p>None yet.</p>',
    '<h1>Lessons</h1>',
    lessons.length ? list(lessons) : '<p>None yet.</p>',
    '<h1>What it got wrong</h1>',
    wrong.length ? list(wrong) : '<p>Nothing so far.</p>',
    `<p><em>Updated ${escape(updatedAt)}.</em></p>`,
  ].join('');

  return { title: 'Durga company handbook', body };
}

const PAGE_KEY = (spaceId) => `durga-handbook:${spaceId}`;
const jsonHeaders = { 'content-type': 'application/json', accept: 'application/json' };

async function createPage(requestConfluence, spaceId, page) {
  const res = await requestConfluence('/wiki/api/v2/pages', {
    method: 'POST', headers: jsonHeaders,
    body: JSON.stringify({ spaceId, status: 'current', title: page.title, body: { representation: 'storage', value: page.body } }),
  });
  if (!res.ok) throw new Error(`Confluence refused the new page (${res.status}).`);
  const made = await res.json();
  return { id: made.id, version: made.version?.number ?? 1 };
}

async function updatePage(requestConfluence, id, version, page) {
  return requestConfluence(`/wiki/api/v2/pages/${id}`, {
    method: 'PUT', headers: jsonHeaders,
    body: JSON.stringify({ id, status: 'current', title: page.title, body: { representation: 'storage', value: page.body }, version: { number: version, message: 'Updated by Durga' } }),
  });
}

/** Creates the page once, then updates it. Re-creates it if it was deleted, and retries once on a version conflict. */
async function publish({ requestConfluence, kvs, spaceId, page }) {
  const key = PAGE_KEY(spaceId);
  const stored = await kvs.get(key);

  if (!stored) {
    const made = await createPage(requestConfluence, spaceId, page);
    await kvs.set(key, made);
    return made;
  }

  let res = await updatePage(requestConfluence, stored.id, stored.version + 1, page);
  if (res.ok) {
    const updated = await res.json();
    const saved = { id: updated.id, version: updated.version?.number ?? stored.version + 1 };
    await kvs.set(key, saved);
    return saved;
  }

  if (res.status === 404) {
    const made = await createPage(requestConfluence, spaceId, page);
    await kvs.set(key, made);
    return made;
  }

  if (res.status === 409) {
    const read = await requestConfluence(`/wiki/api/v2/pages/${stored.id}`, { method: 'GET', headers: { accept: 'application/json' } });
    const current = await read.json();
    res = await updatePage(requestConfluence, stored.id, current.version.number + 1, page);
    if (!res.ok) throw new Error(`Confluence still refused the update (${res.status}).`);
    const updated = await res.json();
    const saved = { id: updated.id, version: updated.version?.number ?? current.version.number + 1 };
    await kvs.set(key, saved);
    return saved;
  }

  throw new Error(`Confluence refused the update (${res.status}).`);
}

module.exports = { handbook, publish };
