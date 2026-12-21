// Read-only tools for Rovo. Each answers in short plain text with links.
// They may only read: nothing here starts, ships, stops or undoes a run.
// A person does that on the card in Jira.
const front = require('./front');

// The only front-door calls these tools may make.
const READS = new Set(['getOverview', 'getWhy', 'getMemory', 'getCosts']);

const clean = (value, max = 400) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const webUrl = (value) => (typeof value === 'string' && /^https:\/\/\S+$/.test(value) ? value : null);
const money = (value) => {
  const n = Number(value || 0);
  return `$${(Number.isFinite(n) ? n : 0).toFixed(Math.abs(n) > 0 && Math.abs(n) < 0.01 ? 4 : 2)}`;
};

function linkLines(links, max = 4) {
  if (!Array.isArray(links)) return [];
  return links
    .filter((link) => link && webUrl(link.url))
    .slice(0, max)
    .map((link) => `  ${clean(link.label || link.product || 'Link', 80)}: ${link.url}`);
}

/** Build the four tools around a front-door function (the real one by default). */
function create(ask = front.ask) {
  const read = (name, payload) => (READS.has(name) ? ask(name, payload) : Promise.resolve(front.OFFLINE));

  /** What is Durga working on? */
  async function workingOn() {
    const reply = await read('getOverview', {});
    if (!reply.ok) return clean(reply.error.message);
    const data = reply.data || {};
    const current = data.current || null;
    if (!current) {
      return 'Durga is not working on anything right now. Open the Durga page in Jira and pick Start a run to begin one.';
    }
    const active = current.status === 'running' || current.status === 'waiting';
    const lines = [];
    if (active) lines.push(`Durga is working on run #${current.number}: ${clean(current.title, 160)}.`);
    else lines.push(`Durga is not working on anything right now. The last run was #${current.number}: ${clean(current.title, 160)}.`);
    lines.push(`Stage: ${clean(current.stage, 40)}. Status: ${clean(current.status, 40)}.`);
    if (current.issueKey) lines.push(`Ticket: ${clean(current.issueKey, 40)}.`);
    const pr = webUrl(current.pullRequestUrl);
    if (pr) lines.push(`Pull request: ${pr}`);
    lines.push(...linkLines(current.links));
    return lines.join('\n');
  }

  /** Why was this shipped? */
  async function whyShipped(payload) {
    const givenId = payload && typeof payload.runId === 'string' ? payload.runId.trim() : '';
    const overview = await read('getOverview', {});
    let runId = givenId;
    let summary = null;
    if (!givenId) {
      if (!overview.ok) return clean(overview.error.message);
      const recent = Array.isArray(overview.data && overview.data.recent) ? overview.data.recent : [];
      summary = recent.find((run) => run && run.status === 'done') || null;
      if (!summary) return 'Nothing has shipped yet. No Durga run has finished shipping.';
      runId = summary.id;
    } else if (overview.ok) {
      const recent = Array.isArray(overview.data && overview.data.recent) ? overview.data.recent : [];
      const current = overview.data && overview.data.current;
      summary = recent.find((run) => run && run.id === runId)
        || (current && current.id === runId ? current : null);
    }
    const reply = await read('getWhy', { runId });
    if (!reply.ok) return clean(reply.error.message);
    const steps = Array.isArray(reply.data) ? reply.data : [];
    const heading = summary
      ? `Run #${summary.number}: ${clean(summary.title, 160)}.`
      : `Run ${clean(runId, 80)}.`;
    if (!steps.length) return `${heading}\nDurga has no reason recorded for this run yet.`;
    const lines = [heading, 'Why it shipped:'];
    for (const step of steps.slice(0, 12)) {
      let line = `- ${clean(step.label, 80)}: ${clean(step.detail, 300)}`;
      const url = webUrl(step.link && step.link.url);
      if (url) line += ` (${clean(step.link.label || 'Link', 60)}: ${url})`;
      lines.push(line);
    }
    return lines.join('\n');
  }

  /** What did we learn? */
  async function learned() {
    const reply = await read('getMemory', {});
    if (!reply.ok) return clean(reply.error.message);
    const entries = Array.isArray(reply.data) ? reply.data : [];
    if (!entries.length) return 'Durga has not recorded any lessons or decisions yet. They appear after a run has worked on a problem.';
    const lines = ['What Durga has learned:'];
    for (const entry of entries.slice(0, 8)) {
      let line = `- ${clean(entry.title, 120)} (${clean(entry.kind, 20)}, ${clean(entry.department, 20)}): ${clean(entry.body, 240)}`;
      const first = Array.isArray(entry.links) ? entry.links.find((link) => link && webUrl(link.url)) : null;
      if (first) line += ` ${first.url}`;
      lines.push(line);
    }
    return lines.join('\n');
  }

  /** What did it cost? */
  async function cost() {
    const reply = await read('getCosts', {});
    if (!reply.ok) return clean(reply.error.message);
    const data = reply.data || {};
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const limits = data.limits || {};
    const lines = [];
    if (!rows.length) {
      lines.push('No run costs have been recorded yet.');
    } else {
      const sum = (key) => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
      lines.push(`Total AI cost so far: ${money(sum('aiUsd'))} over ${rows.length} run${rows.length === 1 ? '' : 's'}, ${sum('buildMinutes').toFixed(1)} build minutes, ${sum('inputTokens')} input tokens and ${sum('outputTokens')} output tokens.`);
      lines.push('Latest runs:');
      // Rows arrive newest first; show the five newest.
      for (const row of rows.slice(0, 5)) {
        lines.push(`- Run #${row.number} ${clean(row.title, 100)}: ${money(row.aiUsd)}, ${(Number(row.buildMinutes) || 0).toFixed(1)} min build`);
      }
    }
    if (Object.keys(limits).length) {
      lines.push(`Today: ${money(limits.aiUsdToday)} of ${money(limits.aiUsdPerDay)} AI budget, ${Number(limits.runsToday) || 0} of ${Number(limits.runsPerDay) || 0} runs.`);
    }
    return lines.join('\n');
  }

  return { workingOn, whyShipped, learned, cost };
}

const tools = create();

module.exports = { ...tools, create, READS };
