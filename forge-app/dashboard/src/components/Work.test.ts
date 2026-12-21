// Work must show why a run stopped, open every handoff row, and label rows by department and role.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@forge/bridge', () => ({
  invoke: vi.fn(),
  router: { open: vi.fn() },
  view: { theme: { enable: vi.fn() } },
}));

vi.mock('@atlaskit/primitives', async () => {
  const React = await import('react');
  const h = React.createElement;
  const attrs = (props: Record<string, unknown>, drop: string[]) => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      if (drop.includes(key) || value === undefined) continue;
      out[key === 'testId' ? 'data-testid' : key] = value;
    }
    return out;
  };
  const Box = ({ as = 'div', children, ...rest }: any) => h(as, attrs(rest, ['xcss']), children);
  const Stack = ({ children, ...rest }: any) => h('div', attrs(rest, ['space']), children);
  const Inline = ({ children, ...rest }: any) => h('div', attrs(rest, ['space', 'alignBlock', 'alignInline', 'shouldWrap']), children);
  const Text = ({ children, ...rest }: any) => h('span', attrs(rest, ['color', 'weight', 'size']), children);
  return { Box, Stack, Inline, Text, xcss: () => ({}) };
});

vi.mock('@atlaskit/breadcrumbs', async () => {
  const React = await import('react');
  const h = React.createElement;
  const Breadcrumbs = ({ children }: any) => h('nav', { 'aria-label': 'Breadcrumbs' }, children);
  const BreadcrumbsItem = ({ text, href }: any) => h(href ? 'a' : 'span', href ? { href } : {}, text);
  return { default: Breadcrumbs, BreadcrumbsItem };
});

vi.mock('@atlaskit/page-header', async () => {
  const React = await import('react');
  const h = React.createElement;
  return {
    default: ({ breadcrumbs, actions, children, testId }: any) => h(
      'header',
      { 'data-testid': testId },
      breadcrumbs,
      actions,
      h('h1', null, children),
    ),
  };
});

vi.mock('@atlaskit/heading', async () => {
  const React = await import('react');
  return { default: ({ size, children }: any) => React.createElement('h2', { 'data-size': size }, children) };
});

vi.mock('@atlaskit/lozenge', async () => {
  const React = await import('react');
  return {
    default: ({ appearance, testId, children }: any) => React.createElement(
      'span',
      { 'data-appearance': appearance, 'data-testid': testId },
      children,
    ),
  };
});

vi.mock('@atlaskit/button/new', async () => {
  const React = await import('react');
  return {
    default: ({ appearance, children, testId, isDisabled, ...rest }: any) => React.createElement(
      'button',
      { type: 'button', 'data-appearance': appearance, 'data-testid': testId, disabled: isDisabled, ...rest },
      children,
    ),
  };
});

vi.mock('@atlaskit/section-message', async () => {
  const React = await import('react');
  return {
    default: ({ appearance, testId, children }: any) => React.createElement(
      'div',
      { 'data-appearance': appearance, 'data-testid': testId },
      children,
    ),
  };
});

vi.mock('@atlaskit/dynamic-table', async () => {
  const React = await import('react');
  const h = React.createElement;
  return {
    default: ({ head, rows, label, testId }: any) => h(
      'table',
      { 'data-testid': testId },
      h('caption', null, label),
      h('thead', null, h('tr', null, head.cells.map((cell: any, i: number) => h('th', { key: i }, cell.content)))),
      h('tbody', null, rows.map((row: any) => h(
        'tr',
        { key: row.key, 'data-testid': row.testId },
        row.cells.map((cell: any, i: number) => h('td', { key: i }, cell.content)),
      ))),
    ),
  };
});

import type { RunSummary } from '../../../../contracts/api.ts';
import type { Handoff, Run } from '../../../../contracts/types.ts';
import { buildStore } from '../../dev/fixtures.ts';
import {
  HandoffDetails, PRODUCED_LIMIT, RunTable, Timeline, TimelineRow, handoffTitle, timelineSteps,
} from './Work.tsx';

function renderTimeline(run: Run): string {
  return renderToStaticMarkup(createElement(Timeline, { run }));
}

function run(over: Partial<Run>): Run {
  const base = buildStore('blocked').runs[0]!;
  return { ...base, ...over };
}

const handoff = (over: Partial<Handoff> = {}): Handoff => ({
  id: 'h-qc', runId: 'r1', department: 'quality', role: 'checker',
  startedAt: '2026-12-20T10:00:00Z', endedAt: '2026-12-20T10:05:00Z',
  outcome: 'rejected', received: 'First fix', produced: 'Line one\nLine two',
  reason: 'Basket check failed',
  links: [{ product: 'loom', label: 'The proof', url: 'https://example.com/loom/proof' }],
  use: { model: 'gpt-oss-120b', family: 'gpt-oss', inputTokens: 1200, outputTokens: 300, costUsd: 0.0021 },
  ...over,
});

describe('Work: why a run stopped', () => {
  it('shows blockedReason next to the status for a blocked run', () => {
    const html = renderTimeline(buildStore('blocked').runs[0]!);
    expect(html).toContain('Blocked');
    expect(html).toContain('Why it stopped: The workshop needs a Loom token to record the proof.');
  });

  it('shows a reason for failed and stopped runs too', () => {
    for (const status of ['failed', 'stopped'] as const) {
      const html = renderTimeline(run({ status, blockedReason: 'The workshop was unreachable.' }));
      expect(html).toContain('Why it stopped: The workshop was unreachable.');
    }
  });

  it('does not show a reason on a running run', () => {
    const html = renderTimeline(run({ status: 'running', blockedReason: 'Stale reason' }));
    expect(html).not.toContain('Why it stopped');
  });

  it('renders the reason as text, never HTML', () => {
    const html = renderTimeline(run({ status: 'blocked', blockedReason: '<b>bad</b> & worse' }));
    expect(html).toContain('Why it stopped: &lt;b&gt;bad&lt;/b&gt; &amp; worse');
    expect(html).not.toContain('<b>bad</b>');
  });
});

describe('Work: page header and run list', () => {
  it('starts a run detail with breadcrumbs Durga > Work > Run N and its status lozenge', () => {
    const r = buildStore('blocked').runs[0]!;
    const html = renderTimeline(r);
    expect(html).toContain('data-testid="work-page-header"');
    expect(html).toMatch(/<a href="#\/floor">Durga<\/a>/);
    expect(html).toMatch(/<a href="#\/work">Work<\/a>/);
    expect(html).toContain(`<span>Run ${r.number}</span>`);
    expect(html).toContain('data-appearance="moved">Blocked<');
  });

  it('shows the runs table columns, status lozenges and row link to each run', () => {
    const r = buildStore('blocked').runs[0]!;
    const summary: RunSummary = {
      id: r.id, number: r.number, title: r.title, stage: r.stage, status: r.status,
      startedAt: r.startedAt, updatedAt: r.updatedAt, issueKey: r.issueKey,
      proof: null, recorded: true, tickets: [],
    };
    const html = renderToStaticMarkup(createElement(RunTable, { runs: [summary] }));
    for (const column of ['Run', 'Title', 'Status', 'Stage', 'Started']) {
      expect(html).toContain(`<th>${column}</th>`);
    }
    expect(html).toContain(`#${r.number}`);
    expect(html).toContain(r.title);
    expect(html).toContain('href="#/work/r1"');
    expect(html).toContain('data-appearance="moved">Blocked<');
    expect(html).toContain('data-testid="recorded-label"');
    expect(html).toContain('Recorded run');
    expect(html).toContain('data-testid="run-row-r1"');
  });
});

describe('Work: handoff rows', () => {
  it('labels rows from department and role only', () => {
    const r = run({
      handoffs: [
        handoff({ department: 'support', role: 'maker', outcome: 'accepted', reason: null }),
      ],
    });
    const steps = timelineSteps(r);
    expect(steps.map((s) => s.title)).toContain('Support · Maker');
    expect(steps.map((s) => s.title)).not.toContain('Reply');
    const html = renderTimeline(r);
    expect(html).toContain('Support · Maker');
    expect(html).not.toContain('>Reply<');
    expect(handoffTitle(handoff({ department: 'quality', role: 'checker' }))).toBe('Quality · Checker');
  });

  it('has a + toggle with aria-expanded for every row', () => {
    const html = renderTimeline(buildStore('blocked').runs[0]!);
    const toggles = html.match(/<button[^>]*data-testid="timeline-toggle"[^>]*>/g) ?? [];
    expect(toggles.length).toBeGreaterThan(0);
    for (const tag of toggles) {
      expect(tag).toContain('aria-expanded="false"');
      expect(tag).toContain('aria-controls=');
    }
    expect(html).toContain('>+</span>');
  });

  it('opens a row and shows outcome, reason, produced text, model use and links', () => {
    const h = handoff();
    const step = timelineSteps(run({ handoffs: [h] })).find((s) => s.kind === 'handoff')!;
    const closed = renderToStaticMarkup(createElement(TimelineRow, { step }));
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).not.toContain('handoff-details');

    const open = renderToStaticMarkup(createElement(TimelineRow, { step, defaultOpen: true }));
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain('data-testid="handoff-details"');
    expect(open).toContain('Outcome: Rejected');
    expect(open).toContain('data-appearance="warning"');
    expect(open).toContain('Refused because: Basket check failed');
    expect(open).toContain('What it received');
    expect(open).toContain('First fix');
    expect(open).toContain('What it produced');
    expect(open).toContain('Line one\nLine two');
    expect(open).toContain('Model: gpt-oss-120b');
    expect(open).toContain('Family: gpt-oss');
    expect(open).toContain('Tokens: 1.2K in · 300 out');
    expect(open).toContain('Cost: $0.0021');
    expect(open).toContain('The proof');
  });

  it('accepts Enter or Space through a native button', () => {
    const step = timelineSteps(run({ handoffs: [handoff()] }))[0]!;
    const html = renderToStaticMarkup(createElement(TimelineRow, { step }));
    expect(html).toMatch(/<button[^>]*type="button"[^>]*data-testid="timeline-toggle"/);
  });

  it('marks rejected and error outcomes with a word in the row', () => {
    for (const outcome of ['rejected', 'error'] as const) {
      const r = run({ handoffs: [handoff({ outcome })] });
      const html = renderTimeline(r);
      const word = outcome === 'rejected' ? 'Sent back' : 'Error';
      expect(html).toMatch(new RegExp(`<span data-testid="timeline-outcome"><span data-appearance="[^"]+">${word}</span></span>`));
    }
  });

  it('caps produced text at 4,000 characters and offers Show all', () => {
    const produced = `${'a'.repeat(PRODUCED_LIMIT)}SECRET-TAIL`;
    const html = renderToStaticMarkup(createElement(HandoffDetails, { handoff: handoff({ produced }) }));
    expect(html).toContain('a'.repeat(PRODUCED_LIMIT));
    expect(html).toContain('Show all');
    expect(html).not.toContain('SECRET-TAIL');
  });

  it('does not offer Show all when produced text fits', () => {
    const html = renderToStaticMarkup(createElement(HandoffDetails, { handoff: handoff({ produced: 'Short answer' }) }));
    expect(html).toContain('Short answer');
    expect(html).not.toContain('Show all');
  });

  it('hides model use when use is null', () => {
    const html = renderToStaticMarkup(createElement(HandoffDetails, { handoff: handoff({ use: null }) }));
    expect(html).not.toContain('Model:');
    expect(html).not.toContain('Cost:');
  });
});

describe('Work: run context', () => {
  it('shows owner, team and goal at the top of the run with a loading state', () => {
    const html = renderTimeline(buildStore('blocked').runs[0]!);
    expect(html).toContain('class="run-context"');
    expect(html).toContain('aria-label="Owner, team and goal"');
    expect(html).toContain('Loading context');
  });
});

// Atlaskit's CommonJS builds load .css files that Node cannot read; these reach the page through the shared helpers.
vi.mock('@atlaskit/spinner', async () => {
  const { createElement } = await import('react');
  return { default: ({ label }: any) => createElement('span', { role: 'status' }, label) };
});
for (const name of ['check-circle', 'clock', 'cross-circle']) {
  vi.doMock(`@atlaskit/icon/core/${name}`, async () => {
    const { createElement } = await import('react');
    return { default: ({ label }: any) => createElement('span', { 'aria-label': label || undefined }) };
  });
}
