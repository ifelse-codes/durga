// The Floor must say in plain text why a blocked, failed or stopped run stopped,
// and must show the judge buttons' state, busy labels, refusals and judge lines in words.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const state = vi.hoisted(() => ({
  run: null as import('../../../../contracts/types.ts').Run | null,
  overview: null as import('../../../../contracts/api.ts').Overview | null,
}));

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

vi.mock('@atlaskit/empty-state', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ header, description, testId }: any) =>
      createElement('div', { 'data-testid': testId },
        createElement('h2', null, header),
        createElement('p', null, description),
      ),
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


vi.mock('../store.tsx', () => ({
  useApp: () => ({
    overview: state.overview ?? {
      current: state.run,
      recent: [],
      limits: { runsToday: 1, runsPerDay: 10, aiUsdToday: 0.4, aiUsdPerDay: 2, cardsToday: 1, cardsPerDay: 20 },
      sampleDataReady: true,
      shop: null,
      breakIt: { enabled: true, reason: '' },
      badRelease: { enabled: false, reason: '' },
    },
    loading: false,
    error: null,
    lastUpdated: null,
    theme: 'light',
    refresh: async () => {},
  }),
}));

import type { Overview } from '../../../../contracts/api.ts';
import type { Run } from '../../../../contracts/types.ts';
import { buildStore, overviewFrom, type SceneName } from '../../dev/fixtures.ts';
import {
  Floor, FloorHeaderView, RecordedFloorView, judgeActionFeedback, judgeLines, type FloorHeaderViewProps,
} from './Floor.tsx';

function renderFloor(run: Run | null): string {
  state.overview = null;
  state.run = run;
  return renderToStaticMarkup(createElement(Floor));
}

function renderScene(scene: SceneName): string {
  const overview = overviewFrom(buildStore(scene));
  state.overview = overview;
  state.run = overview.current;
  return renderToStaticMarkup(createElement(Floor));
}

function renderHeader(over: Partial<FloorHeaderViewProps> = {}): string {
  const store = buildStore('ship');
  const props: FloorHeaderViewProps = {
    run: store.runs[0]!,
    overview: overviewFrom(store),
    busy: null,
    confirm: null,
    feedback: null,
    onStop: () => {},
    onBreak: () => {},
    onConfirmBreak: () => {},
    onBad: () => {},
    onConfirmBad: () => {},
    onCancel: () => {},
    ...over,
  };
  return renderToStaticMarkup(createElement(FloorHeaderView, props));
}

function buttonTag(html: string, testId: string): string {
  return html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';
}

function buttonText(html: string, testId: string): string {
  const match = html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>([\\s\\S]*?)<\\/button>`));
  return (match?.[1] ?? '').replace(/<[^>]+>/g, '');
}

const blocked = (): Run => buildStore('blocked').runs[0]!;

describe('Floor: why a run stopped', () => {
  it('shows blockedReason next to the Blocked status', () => {
    const html = renderFloor(blocked());
    expect(html).toContain('Blocked');
    expect(html).toContain('Why it stopped: The workshop needs a Loom token to record the proof.');
    expect(html).toContain('data-testid="stop-reason"');
  });

  it('shows a reason for failed and stopped runs too', () => {
    for (const status of ['failed', 'stopped'] as const) {
      const html = renderFloor({ ...blocked(), status, blockedReason: 'The proof runner broke.' });
      expect(html).toContain('Why it stopped: The proof runner broke.');
    }
  });

  it('does not show a reason for a running or done run', () => {
    for (const status of ['running', 'done'] as const) {
      const html = renderFloor({ ...blocked(), status, blockedReason: 'Stale reason' });
      expect(html).not.toContain('Why it stopped');
    }
  });

  it('renders the reason as text, never HTML', () => {
    const html = renderFloor({ ...blocked(), blockedReason: '<script>alert(1)</script>' });
    expect(html).toContain('Why it stopped: &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  it('shows the Memory desk context with its loading state', () => {
    const html = renderFloor(blocked());
    expect(html).toContain('data-testid="memory-desk"');
    expect(html).toContain('Memory');
    expect(html).toContain('Loading context');
  });
});

describe('Floor: judge buttons', () => {
  it('enables Break it at ship and shows the disabled Bad release reason as text', () => {
    const store = buildStore('ship');
    const overview = overviewFrom(store);
    expect(overview.breakIt).toEqual({ enabled: true, reason: '' });
    expect(overview.badRelease.enabled).toBe(false);
    const html = renderScene('ship');
    expect(buttonTag(html, 'break-it')).not.toContain('disabled');
    expect(buttonTag(html, 'bad-release')).toContain('disabled');
    expect(html).toContain('Bad release works after a run is live and healthy.');
    expect(html).toContain('data-testid="bad-release-reason"');
    expect(html).not.toContain('This is not ready yet.');
  });

  it('enables Bad release on a live healthy done run and disables Break it with its reason', () => {
    const overview = overviewFrom(buildStore('done'));
    expect(overview.badRelease).toEqual({ enabled: true, reason: '' });
    expect(overview.breakIt.enabled).toBe(false);
    const html = renderScene('done');
    expect(buttonTag(html, 'bad-release')).not.toContain('disabled');
    expect(buttonTag(html, 'break-it')).toContain('disabled');
    expect(html).toContain('Break it works while a change is being proved or waits for a swipe.');
    expect(html).toContain('data-testid="break-it-reason"');
  });

  it('shows an already-used button as disabled with its reason', () => {
    const store = buildStore('judge-break');
    const html = renderHeader({ run: store.runs[0]!, overview: overviewFrom(store) });
    expect(buttonTag(html, 'break-it')).toContain('disabled');
    expect(html).toContain('Already used in this run.');
  });

  it('shows a busy label and disables both judge buttons while calling', () => {
    const breaking = renderHeader({ busy: 'breakIt' });
    expect(buttonTag(breaking, 'break-it')).toContain('disabled');
    expect(buttonText(breaking, 'break-it')).toBe('Breaking it…');
    expect(buttonTag(breaking, 'bad-release')).toContain('disabled');
    expect(buttonTag(breaking, 'stop-run')).toContain('disabled');

    const done = buildStore('done');
    const bad = renderHeader({ run: done.runs[0]!, overview: overviewFrom(done), busy: 'badRelease' });
    expect(buttonTag(bad, 'bad-release')).toContain('disabled');
    expect(buttonText(bad, 'bad-release')).toBe('Sending bad release…');
    expect(buttonTag(bad, 'break-it')).toContain('disabled');
  });

  it('turns a refusal into an alert in words', () => {
    const feedback = judgeActionFeedback('breakIt', {
      ok: false,
      error: { code: 'not-allowed', message: 'Already used in this run.' },
    });
    expect(feedback).toEqual({ tone: 'error', text: 'Already used in this run.' });
    const html = renderHeader({ feedback });
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-testid="judge-feedback"');
    expect(html).toContain('Already used in this run.');
  });

  it('turns a success into a status line in words', () => {
    const run = buildStore('done').runs[0]!;
    const feedback = judgeActionFeedback('badRelease', { ok: true, data: run });
    expect(feedback.tone).toBe('ok');
    expect(feedback.text).toBe('Bad release requested. A judge is putting a bad version live for Operations to undo.');
    const html = renderHeader({ run, overview: overviewFrom(buildStore('done')), feedback });
    expect(html).toContain('role="status"');
    expect(html).toContain('data-testid="judge-feedback"');
    expect(html).toContain(feedback.text);
  });

  it('uses native buttons for keyboard use and native Yes/No confirm buttons', () => {
    expect(buttonTag(renderHeader(), 'break-it')).toContain('type="button"');
    const confirming = renderHeader({ confirm: 'breakIt' });
    expect(buttonTag(confirming, 'confirm-break-it')).toContain('type="button"');
    expect(buttonText(confirming, 'confirm-break-it')).toBe('Yes');
    const labels = [...confirming.matchAll(/<button[^>]*type="button"[^>]*>([\s\S]*?)<\/button>/g)]
      .map((m) => (m[1] ?? '').replace(/<[^>]+>/g, ''));
    expect(labels).toContain('No');
    const badConfirm = renderHeader({ confirm: 'badRelease' });
    expect(buttonTag(badConfirm, 'confirm-bad-release')).toContain('type="button"');
  });
});

describe('Floor: judge lines', () => {
  it('says what Break it did with the shortened commit', () => {
    const run = buildStore('judge-break').runs[0]!;
    expect(judgeLines(run)).toEqual([
      "A judge put the customer's bug back (commit b1b2b3b). Quality must refuse it.",
    ]);
    const html = renderFloor(run);
    expect(html).toContain('data-testid="judge-line"');
    expect(html).toContain('bug back (commit b1b2b3b). Quality must refuse it.');
  });

  it('says what Bad release did with the shortened commit', () => {
    const run = buildStore('judge-bad').runs[0]!;
    expect(judgeLines(run)).toEqual([
      'A judge put a bad version live (commit c1c2c3c). Operations must undo it.',
    ]);
    const html = renderFloor(run);
    expect(html).toContain('data-testid="judge-line"');
    expect(html).toContain('version live (commit c1c2c3c). Operations must undo it.');
  });

  it('says the commit is being prepared while it is null', () => {
    const breaking = buildStore('judge-preparing').runs[0]!;
    expect(judgeLines(breaking)).toEqual([
      "A judge put the customer's bug back (commit is being prepared). Quality must refuse it.",
    ]);
    const html = renderFloor(breaking);
    expect(html).toContain('Quality must refuse it.');

    const bad = buildStore('judge-bad').runs[0]!;
    const preparing: Run = {
      ...bad,
      judge: { breakIt: null, badRelease: { by: 'u1', at: bad.judge!.badRelease!.at, commit: null } },
    };
    expect(judgeLines(preparing)).toEqual([
      'A judge put a bad version live (commit is being prepared). Operations must undo it.',
    ]);
  });

  it('treats a missing judge field as neither used and shows both lines when both are set', () => {
    const run = buildStore('blocked').runs[0]!;
    expect(judgeLines({ ...run, judge: undefined })).toEqual([]);
    const breakRun = buildStore('judge-break').runs[0]!;
    const badRun = buildStore('judge-bad').runs[0]!;
    const both: Run = {
      ...breakRun,
      judge: { breakIt: breakRun.judge!.breakIt, badRelease: badRun.judge!.badRelease },
    };
    expect(judgeLines(both)).toHaveLength(2);
    const html = renderHeader({ run: both, overview: overviewFrom(buildStore('judge-break')) as Overview });
    expect(html).toContain('Quality must refuse it.');
    expect(html).toContain('Operations must undo it.');
  });
});

describe('Resume', () => {
  const at = (scene: SceneName, over: Partial<FloorHeaderViewProps> = {}) => {
    const store = buildStore(scene);
    return renderHeader({ run: store.runs[0]!, overview: overviewFrom(store), onResume: () => {}, ...over });
  };
  it('shows only on a blocked run, and says it is working while it is', () => {
    expect(at('blocked')).toContain('data-testid="resume-run"');
    expect(at('blocked')).toContain('>Resume<');
    expect(at('blocked', { busy: 'resume' })).toContain('Resuming…');
    expect(at('running')).not.toContain('resume-run');
    expect(at('done')).not.toContain('resume-run');
    expect(at('blocked', { onResume: undefined })).not.toContain('resume-run');
  });
});

describe('status words', () => {
  it('never repeats the lozenge word as the stage', () => {
    for (const scene of ['done', 'blocked'] as SceneName[]) {
      const store = buildStore(scene);
      const html = renderHeader({ run: store.runs[0]!, overview: overviewFrom(store) });
      const word = scene === 'done' ? 'Done' : 'Blocked';
      expect(html.split(`>${word}<`).length - 1).toBe(1);
    }
  });
});

describe('footer', () => {
  it('starts with "Updated" when there is no commit, never with a lone dot', () => {
    const run = { ...buildStore('done').runs[0]!, commit: null } as Run;
    const html = renderFloor(run);
    expect(html).toContain('Updated ');
    expect(html).not.toMatch(/>\s*·\s*Updated/);
  });
});

describe('RecordedFloor', () => {
  const recorded = (): Run => buildStore('recorded').runs[0]!;
  const renderRecorded = (state: Parameters<typeof RecordedFloorView>[0]['state']): string =>
    renderToStaticMarkup(createElement(RecordedFloorView, { state }));

  it('shows the loading line while loading', () => {
    const html = renderRecorded({ kind: 'loading' });
    expect(html).toContain('Loading the recorded run');
    expect(html).toContain('role="status"');
  });

  it('shows the error state on error', () => {
    const html = renderRecorded({ kind: 'error', message: 'The Durga service did not answer.' });
    expect(html).toContain('data-testid="error-state"');
    expect(html).toContain('The Durga service did not answer.');
  });

  it('shows an empty state when there is no recorded run yet', () => {
    const html = renderRecorded({ kind: 'empty' });
    expect(html).toContain('data-testid="empty-state"');
    expect(html).toContain('No recorded run yet');
    expect(html).toContain('A recorded run appears here after Durga finishes its first run.');
  });

  it('shows the recorded note, the recorded label and no action buttons', () => {
    const run = recorded();
    const html = renderRecorded({ kind: 'run', run });
    expect(html).toContain('data-testid="recorded-note"');
    expect(html).toContain(
      'Recorded run. This is a replay of run 3, which finished earlier. Nothing here can change or ship.',
    );
    expect(html).toContain('data-testid="recorded-label"');
    expect(html).toContain('Recorded run');
    expect(html).toContain('data-testid="floor"');
    expect(html).toContain('data-testid="memory-desk"');
    for (const testId of ['stop-run', 'break-it', 'bad-release', 'resume-run']) {
      expect(html).not.toContain(`data-testid="${testId}"`);
    }
    for (const label of ['Stop', 'Break it', 'Bad release', 'Resume']) {
      expect(html).not.toContain(`>${label}<`);
    }
  });
});
