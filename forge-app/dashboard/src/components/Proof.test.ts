// Proof: breadcrumbs and verdict, checks table, films and the kept review/security facts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const state = vi.hoisted(() => ({
  run: null as import('../../../../contracts/types.ts').Run | null,
  loading: false,
  error: null as string | null,
}));

vi.mock('@forge/bridge', () => ({
  invoke: vi.fn(),
  router: { open: vi.fn() },
  view: { theme: { enable: vi.fn() } },
}));

vi.mock('../store.tsx', () => ({
  useRun: () => state,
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
        { key: row.key },
        row.cells.map((cell: any, i: number) => h('td', { key: i }, cell.content)),
      ))),
    ),
  };
});

import type { Run } from '../../../../contracts/types.ts';
import { buildStore } from '../../dev/fixtures.ts';
import { Proof } from './Proof.tsx';

function renderProof(run: Run | null): string {
  state.run = run;
  return renderToStaticMarkup(createElement(Proof, { id: 'r1' }));
}

beforeEach(() => {
  state.run = null;
  state.loading = false;
  state.error = null;
});

describe('Proof: header and verdict', () => {
  it('starts with breadcrumbs Durga > Proof > Run N and the verdict lozenge', () => {
    const run = buildStore('done').runs[0]!;
    const html = renderProof(run);
    expect(html).toContain('data-testid="proof-page-header"');
    expect(html).toMatch(/<a href="#\/floor">Durga<\/a>/);
    expect(html).toMatch(/<a href="#\/proof">Proof<\/a>/);
    expect(html).toContain(`<span>Run ${run.number}</span>`);
    expect(html).toContain('data-testid="verdict"');
    expect(html).toContain('data-verdict="passed"');
    expect(html).toContain('data-appearance="success">Passed<');
  });

  it('keeps the recorded label and the not-proven state', () => {
    const recorded = buildStore('recorded').runs[0]!;
    const recordedHtml = renderProof(recorded);
    expect(recordedHtml).toContain('data-testid="recorded-label"');
    expect(recordedHtml).toContain('Recorded run');

    const waiting = buildStore('running').runs[0]!;
    const waitingHtml = renderProof(waiting);
    expect(waitingHtml).toContain('Not proven yet');
  });
});

describe('Proof: checks table and films', () => {
  it('shows checks as a table with Check, Requirement, Verdict lozenge and Evidence columns', () => {
    const run = buildStore('done').runs[0]!;
    const html = renderProof(run);
    expect(html).toContain('data-testid="proof-checks"');
    for (const column of ['Check', 'Requirement', 'Verdict', 'Evidence']) {
      expect(html).toContain(`<th>${column}</th>`);
    }
    expect(html).toContain('Search matches case-insensitively');
    expect(html).toContain('When a shopper searches &quot;mug&quot;, then the mug appears');
    expect(html).toContain('data-appearance="success">Passed<');
    expect(html).toContain('Check c1');
  });

  it('shows failed verdicts as removed lozenges', () => {
    const run = buildStore('rejected').runs[0]!;
    const html = renderProof(run);
    expect(html).toContain('Search matches case-insensitively');
    expect(html).toContain('data-appearance="removed">Failed<');
  });

  it('shows before and after films side by side with their captions', () => {
    const run = buildStore('done').runs[0]!;
    const html = renderProof(run);
    expect(html).toContain('>Before<');
    expect(html).toContain('>After<');
    expect(html).toContain('Before film');
    expect(html).toContain('After film');
    expect(html).toContain('example.com');
    expect(html).not.toContain('No films for this proof');
  });

  it('shows the information message when there are no films', () => {
    const run = buildStore('done').runs[0]!;
    const proof = run.proofs[0]!;
    const html = renderProof({
      ...run,
      proofs: [{ ...proof, beforeVideoUrl: null, afterVideoUrl: null }],
    });
    expect(html).toContain('data-appearance="information"');
    expect(html).toContain('No films for this proof');
    expect(html).not.toContain('Before film');
    expect(html).not.toContain('After film');
  });
});

describe('Proof: facts, attempts, review and security', () => {
  it('keeps the facts, attempts, review and security sections', () => {
    const run = buildStore('done').runs[0]!;
    const html = renderProof(run);
    expect(html).toContain('Run');
    expect(html).toContain(`#${run.number} — Search now finds`);
    expect(html).toContain('Commit');
    expect(html).toContain('Praman');
    expect(html).toContain('0.4.1');
    expect(html).toContain('Build time');
    expect(html).toContain('1m 14s');
    expect(html).toContain('Attempt 1');
    expect(html).toContain('Workshop run');
    expect(html).toContain('by glm');
    expect(html).toContain('Accepted');
    expect(html).toContain('Clear');
  });

  it('keeps the empty, loading and error states', () => {
    expect(renderProof(null)).toContain('No run to prove yet.');

    state.loading = true;
    const loading = renderToStaticMarkup(createElement(Proof, { id: 'r1' }));
    expect(loading).toContain('Loading proof');

    state.loading = false;
    state.error = 'Could not load the proof.';
    const error = renderToStaticMarkup(createElement(Proof, { id: 'r1' }));
    expect(error).toContain('Something went wrong.');
    expect(error).toContain('Could not load the proof.');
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
vi.mock('@atlaskit/button/new', async () => {
  const { createElement, forwardRef } = await import('react');
  return { default: forwardRef(({ appearance: _a, isDisabled, isLoading: _l, testId, children, ...rest }: any, ref: any) =>
    createElement('button', { ...rest, ref, type: 'button', disabled: isDisabled || undefined, 'data-testid': testId }, children)) };
});
