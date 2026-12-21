// The run context must show Owner, Team and Goal, with links only for safe URLs,
// plus loading, empty and unavailable states in plain words.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@forge/bridge', () => ({
  invoke: vi.fn(),
  router: { open: vi.fn() },
  view: { theme: { enable: vi.fn() } },
}));

vi.mock('@atlaskit/primitives', async () => {
  const { createElement, forwardRef } = await import('react');
  const make = (tag: string) => forwardRef((props: any, ref: any) => {
    const {
      as, testId, xcss: _xcss, children,
      padding: _p, paddingBlock: _pb, paddingInline: _pi, backgroundColor: _bg,
      grow: _g, space: _sp, alignBlock: _ab, alignInline: _ai, shouldWrap: _sw,
      spread: _spr, rowSpace: _rs, templateColumns: _tc, gap: _gap,
      color: _c, size: _sz, weight: _wt, align: _al, maxLines: _ml,
      ...rest
    } = props;
    return createElement(as ?? tag, { ...rest, ref, 'data-testid': testId }, children);
  });
  return {
    Box: make('div'),
    Stack: make('div'),
    Inline: make('div'),
    Grid: make('div'),
    Text: make('span'),
    Anchor: make('a'),
    Pressable: make('button'),
    xcss: () => ({}),
  };
});

vi.mock('@atlaskit/button/new', async () => {
  const { createElement, forwardRef } = await import('react');
  return {
    default: forwardRef((props: any, ref: any) => {
      const { appearance: _a, isDisabled, isLoading: _l, testId, xcss: _xcss, children, ...rest } = props;
      return createElement(
        'button',
        { ...rest, ref, type: 'button', disabled: isDisabled || undefined, 'data-testid': testId },
        createElement('span', null, children),
      );
    }),
  };
});

vi.mock('@atlaskit/lozenge', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ appearance: _a, testId, children }: any) =>
      createElement('span', { 'data-testid': testId }, children),
  };
});

vi.mock('@atlaskit/section-message', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ testId, children }: any) =>
      createElement('section', { 'data-testid': testId }, children),
  };
});

vi.mock('@atlaskit/spinner', async () => {
  const { createElement } = await import('react');
  return { default: () => createElement('span', { 'aria-hidden': 'true' }) };
});

vi.mock('@atlaskit/heading', async () => {
  const { createElement } = await import('react');
  return { default: ({ children }: any) => createElement('h3', null, children) };
});

vi.mock('@atlaskit/page-header', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ children, breadcrumbs, actions, bottomBar }: any) =>
      createElement('header', null,
        createElement('div', null, breadcrumbs),
        createElement('h1', null, children),
        createElement('div', null, actions),
        createElement('div', null, bottomBar),
      ),
  };
});

vi.mock('@atlaskit/breadcrumbs', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ children }: any) => createElement('nav', { 'aria-label': 'Breadcrumbs' }, children),
    BreadcrumbsItem: ({ text }: any) => createElement('span', null, text),
  };
});

vi.mock('@atlaskit/icon/core/check-circle', async () => {
  const { createElement } = await import('react');
  return { default: () => createElement('svg', { 'aria-hidden': 'true' }) };
});

vi.mock('@atlaskit/icon/core/cross-circle', async () => {
  const { createElement } = await import('react');
  return { default: () => createElement('svg', { 'aria-hidden': 'true' }) };
});

vi.mock('@atlaskit/icon/core/clock', async () => {
  const { createElement } = await import('react');
  return { default: () => createElement('svg', { 'aria-hidden': 'true' }) };
});

vi.mock('@atlaskit/tokens', async () => ({
  token: (name: string) => `var(--ds-${name.replace(/\./g, '-')})`,
}));

vi.mock('@atlaskit/tokens/set-global-theme', async () => ({
  setGlobalTheme: async () => () => {},
}));


import type { RunContext } from '../../../../contracts/api.ts';
import { buildStore } from '../../dev/fixtures.ts';
import { ContextView, RunContextBlock, type ContextState } from './Context.tsx';

const render = (state: ContextState, compact = false): string =>
  renderToStaticMarkup(createElement(ContextView, { state, compact }));

describe('run context', () => {
  it('shows Owner, Team and Goal with a link when the goal has an https URL', () => {
    const context = buildStore('running').context;
    const html = render({ status: 'ready', context });
    expect(html).toContain('Owner');
    expect(html).toContain('Team');
    expect(html).toContain('Goal');
    expect(html).toContain('Asha Rao');
    expect(html).toContain('Storefront');
    expect(html).toContain('Make search forgiving');
    expect(html).toContain('href="https://example.com/goals/search"');
    expect(html).toContain('data-testid="run-context"');
  });

  it('does not make a link for an unsafe or missing goal URL', () => {
    const context: RunContext = {
      owner: { accountId: 'u1', name: 'Asha Rao' },
      teams: [{ id: 't1', name: 'Storefront' }],
      goals: [
        { id: 'g1', name: 'Plain goal', url: null },
        { id: 'g2', name: 'Bad goal', url: 'javascript:alert(1)' },
      ],
      available: true,
      reason: null,
    };
    const html = render({ status: 'ready', context });
    expect(html).toContain('Plain goal');
    expect(html).toContain('Bad goal');
    expect(html).not.toContain('href=');
    expect(html).not.toContain('javascript:');
  });

  it('shows the loading state while context is being read', () => {
    const html = render({ status: 'loading' });
    expect(html).toContain('Loading context');
  });

  it('shows the empty state when no team or goal is linked', () => {
    const html = render({ status: 'ready', context: buildStore('empty').context });
    expect(html).toContain('Owner');
    expect(html).toContain('Team');
    expect(html).toContain('Goal');
    expect(html).toContain('No team or goal is linked yet.');
  });

  it('shows the unavailable reason in words, not the empty state', () => {
    const context = buildStore('error').context;
    expect(context.available).toBe(false);
    const html = render({ status: 'ready', context });
    expect(html).toContain('Teamwork Graph is not available here.');
    expect(html).not.toContain('No team or goal is linked yet.');
  });

  it('shows a plain error when getContext fails', () => {
    const html = render({ status: 'error', message: 'That run is hidden.' });
    expect(html).toContain('That run is hidden.');
  });

  it('starts in the loading state when mounted for a run id', () => {
    const html = renderToStaticMarkup(createElement(RunContextBlock, { runId: 'r1' }));
    expect(html).toContain('Loading context');
  });
});
