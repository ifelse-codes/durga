// Setup actions must say what happened: busy labels, success lines, errors and silence.
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Atlassian packages require their compiled CSS from CommonJS; Node needs a stub for that in SSR tests.
const nodeRequire = createRequire(import.meta.url);
nodeRequire.extensions['.css'] = (mod) => { mod.exports = {}; };

// The real bridge refuses to load outside Jira; Setup only needs its shape here.
vi.mock('@forge/bridge', () => ({
  invoke: vi.fn(),
  router: { open: vi.fn() },
  view: { theme: { enable: vi.fn() } },
}));

import type {
  SetupData,
  SetupFeedback,
  SetupViewProps,
} from './Setup.tsx';

const {
  SetupView,
  runSetupAction,
  SETUP_CALL_TIMEOUT_MS,
  SAMPLE_DATA_NO_ANSWER,
  START_RUN_NO_ANSWER,
} = await import('./Setup.tsx');

const setup: SetupData = {
  connections: [],
  sampleDataReady: false,
  canSetUp: true,
  cannotReason: 'Durga sets itself up. Nothing to do here yet.',
};

function render(props: Partial<SetupViewProps> = {}): string {
  return renderToStaticMarkup(createElement(SetupView, {
    setup,
    busy: null,
    feedback: {},
    onAddSample: () => {},
    onStartRun: () => {},
    onDecisions: () => {},
    ...props,
  }));
}

function buttonTag(html: string, testId: string): string {
  return html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';
}

function buttonHtml(html: string, testId: string): string {
  return html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>.*?</button>`))?.[0] ?? '';
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Setup busy buttons', () => {
  it('shows Adding… and disables both buttons while sample data is added', () => {
    const html = render({ busy: 'sample' });
    expect(buttonHtml(html, 'add-sample-data')).toContain('Adding…');
    expect(html).toContain('Add sample complaints</h2>');
    expect(buttonTag(html, 'add-sample-data')).toContain('disabled');
    expect(buttonTag(html, 'start-run')).toContain('disabled');
  });

  it('shows Starting… and disables both buttons while a run starts', () => {
    const html = render({ busy: 'run' });
    expect(buttonHtml(html, 'start-run')).toContain('Starting…');
    expect(buttonHtml(html, 'add-sample-data')).toContain('Add sample complaints');
    expect(buttonTag(html, 'add-sample-data')).toContain('disabled');
    expect(buttonTag(html, 'start-run')).toContain('disabled');
  });
});

describe('Setup action feedback', () => {
  it('reports how many sample complaints arrived', async () => {
    const result = await runSetupAction('sample', async () => ({ ok: true, data: { complaints: 12 } }));
    expect(result).toEqual({
      ok: true,
      feedback: { tone: 'ok', text: '12 sample complaints are in the service desk.' },
    });
    const html = render({ feedback: { sample: result.feedback } });
    expect(html).toContain('role="status"');
    expect(html).toContain('12 sample complaints are in the service desk.');
  });

  it('reports the run number with a link to the Floor', async () => {
    const result = await runSetupAction('run', async () => ({ ok: true, data: { number: 7 } }));
    expect(result).toEqual({
      ok: true,
      feedback: {
        tone: 'ok',
        text: 'Run 7 started.',
        link: { href: '#/floor', label: 'Open the Floor' },
      },
    });
    const html = render({ feedback: { run: result.feedback } });
    expect(html).toContain('role="status"');
    expect(html).toContain('Run 7 started.');
    expect(html).toContain('href="#/floor"');
  });

  it('shows an error reply as an alert with the server message', async () => {
    const result = await runSetupAction('sample', async () => ({
      ok: false,
      error: { code: 'refused', message: 'There are no open customer requests. Add sample complaints first.' },
    }));
    expect(result).toEqual({
      ok: false,
      feedback: {
        tone: 'error',
        text: 'There are no open customer requests. Add sample complaints first.',
      },
    });
    const html = render({ feedback: { sample: result.feedback } });
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-testid="setup-feedback-error"');
    expect(html).toContain('There are no open customer requests. Add sample complaints first.');
  });

  it('links to the recorded run when startRun is refused because runs are used up', async () => {
    const result = await runSetupAction('run', async () => ({
      ok: false,
      error: { code: 'limit', message: 'Daily runs are used up. Try again tomorrow.' },
    }));
    expect(result).toEqual({
      ok: false,
      feedback: {
        tone: 'error',
        text: 'Daily runs are used up. Try again tomorrow.',
        link: { href: '#/recorded', label: 'Watch the recorded run' },
      },
    });
    const html = render({ feedback: { run: result.feedback } });
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-testid="setup-feedback-error"');
    expect(html.match(/href="#\/recorded"/g) ?? []).toHaveLength(2);
  });

  it('does not add the recorded link to another refusal', async () => {
    const result = await runSetupAction('run', async () => ({
      ok: false,
      error: { code: 'refused', message: 'There are no open customer requests.' },
    }));
    expect(result).toEqual({
      ok: false,
      feedback: { tone: 'error', text: 'There are no open customer requests.' },
    });
    expect(result.feedback.link).toBeUndefined();
    const html = render({ feedback: { run: result.feedback } });
    expect(html.match(/href="#\/recorded"/g) ?? []).toHaveLength(1);
  });
});

describe('Setup action failure to answer', () => {
  it('says what to check when the sample call throws', async () => {
    const result = await runSetupAction('sample', async () => { throw new Error('network'); });
    expect(result.ok).toBe(false);
    expect(result.feedback).toEqual({ tone: 'error', text: SAMPLE_DATA_NO_ANSWER });
    const html = render({ feedback: { sample: result.feedback } });
    expect(html).toContain('role="alert"');
    expect(html).toContain(SAMPLE_DATA_NO_ANSWER);
  });

  it('says what to check when the run call throws', async () => {
    const result = await runSetupAction('run', async () => { throw new Error('network'); });
    expect(result.ok).toBe(false);
    expect(result.feedback).toEqual({ tone: 'error', text: START_RUN_NO_ANSWER });
  });

  it('treats the bridge error reply from a throw as no answer', async () => {
    const result = await runSetupAction('run', async () => ({
      ok: false,
      error: { code: 'error', message: 'Failed to fetch' },
    }));
    expect(result.feedback).toEqual({ tone: 'error', text: START_RUN_NO_ANSWER });
  });

  it('times out on sample data after 25 seconds', async () => {
    vi.useFakeTimers();
    const pending = runSetupAction('sample', () => new Promise(() => {}), SETUP_CALL_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(SETUP_CALL_TIMEOUT_MS);
    const result = await pending;
    expect(result).toEqual({ ok: false, feedback: { tone: 'error', text: SAMPLE_DATA_NO_ANSWER } });
  });

  it('times out on a run after 25 seconds', async () => {
    vi.useFakeTimers();
    const pending = runSetupAction('run', () => new Promise(() => {}), SETUP_CALL_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(SETUP_CALL_TIMEOUT_MS);
    const result = await pending;
    expect(result).toEqual({ ok: false, feedback: { tone: 'error', text: START_RUN_NO_ANSWER } });
  });
});

describe('Setup copy', () => {
  it('explains what Start a run reads, not the old server line', () => {
    const html = render();
    expect(html).toContain('Durga reads the open customer requests you can edit and groups them into problems.');
    expect(html).not.toContain('Durga sets itself up. Nothing to do here yet.');
  });

  it('keeps a success line typed as a SetupFeedback', () => {
    const success: SetupFeedback = { tone: 'ok', text: 'Run 3 started.' };
    expect(render({ feedback: { run: success } })).toContain('Run 3 started.');
  });

  it('offers the recorded run as a fourth step linking to #/recorded', () => {
    const html = render();
    expect(html).toContain('Watch the recorded run</h2>');
    expect(html).toContain('A replay of the newest finished run, labelled as recorded.');
    const tag = html.match(/<a[^>]*data-testid="open-recorded"[^>]*>/)?.[0] ?? '';
    expect(tag).toContain('href="#/recorded"');
    expect(html).toContain('data-testid="open-recorded"');
  });
});
