// Setup: four steps to a first run, plus connection health.
import { useCallback, useEffect, useState } from 'react';
import type { Connection, Reply } from '../../../../contracts/api.ts';
import { Anchor, Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import PageHeader from '@atlaskit/page-header';
import Breadcrumbs, { BreadcrumbsItem } from '@atlaskit/breadcrumbs';
import Heading from '@atlaskit/heading';
import Button, { LinkButton } from '@atlaskit/button/new';
import Badge from '@atlaskit/badge';
import Lozenge from '@atlaskit/lozenge';
import DynamicTable from '@atlaskit/dynamic-table';
import SectionMessage from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import EmptyState from '@atlaskit/empty-state';
import { call } from '../api.ts';
import { useApp } from '../store.tsx';
import { formatTime } from '../format.ts';
import { navigate } from '../routes.ts';
import { openLink } from '../links.ts';

type ConnectionAppearance = 'success' | 'default' | 'removed';
const STATE_APPEARANCE: Record<Connection['state'], ConnectionAppearance> = {
  ok: 'success',
  problem: 'removed',
  unknown: 'default',
};
const STATE_WORD: Record<Connection['state'], string> = { ok: 'Connected', problem: 'Problem', unknown: 'Unknown' };

const page = xcss({ maxWidth: '1080px' });
const card = xcss({
  padding: 'space.200',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.large',
  backgroundColor: 'elevation.surface.raised',
});
const steps = xcss({
  listStyle: 'none',
  margin: '0',
  padding: '0',
});

export const SETUP_CALL_TIMEOUT_MS = 25_000;
export const SAMPLE_DATA_NO_ANSWER = 'Durga did not answer. Check Jira before pressing again: some requests may already be there.';
export const START_RUN_NO_ANSWER = 'Durga did not answer. Open the Floor to see if a run started.';

export type SetupAction = 'sample' | 'run';

export interface SetupFeedback {
  tone: 'ok' | 'error';
  text: string;
  link?: { href: string; label: string };
}

export interface SetupData {
  connections: Connection[];
  sampleDataReady: boolean;
  canSetUp: boolean;
  cannotReason: string;
}

type Settled<T> = { answered: true; value: T } | { answered: false };

async function settle<T>(operation: () => Promise<T>, timeoutMs: number): Promise<Settled<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race<T>([
      Promise.resolve().then(operation),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    return { answered: true, value };
  } catch {
    return { answered: false };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function noAnswer(action: SetupAction): SetupFeedback {
  return { tone: 'error', text: action === 'sample' ? SAMPLE_DATA_NO_ANSWER : START_RUN_NO_ANSWER };
}

/** Runs one Setup action, turning replies, throws and timeouts into one feedback line. */
export async function runSetupAction(
  action: SetupAction,
  send: () => Promise<Reply<unknown>>,
  timeoutMs = SETUP_CALL_TIMEOUT_MS,
): Promise<{ ok: boolean; feedback: SetupFeedback }> {
  const settled = await settle(send, timeoutMs);
  if (!settled.answered) return { ok: false, feedback: noAnswer(action) };
  const reply = settled.value;
  if (!reply.ok) {
    // `call` uses code 'error' when the bridge itself threw.
    if (reply.error.code === 'error') return { ok: false, feedback: noAnswer(action) };
    const feedback: SetupFeedback = { tone: 'error', text: reply.error.message };
    if (action === 'run' && reply.error.message.includes('used up')) {
      feedback.link = { href: '#/recorded', label: 'Watch the recorded run' };
    }
    return { ok: false, feedback };
  }
  if (action === 'sample') {
    const data = reply.data as { complaints: number };
    return { ok: true, feedback: { tone: 'ok', text: `${data.complaints} sample complaints are in the service desk.` } };
  }
  const data = reply.data as { number: number };
  return {
    ok: true,
    feedback: { tone: 'ok', text: `Run ${data.number} started.`, link: { href: '#/floor', label: 'Open the Floor' } },
  };
}

function FeedbackLine({ feedback }: { feedback: SetupFeedback }) {
  if (feedback.tone === 'error') {
    return (
      <Box role="alert">
        <SectionMessage appearance="error" testId="setup-feedback-error">
          {feedback.text}
          {feedback.link && (
            <>
              {' '}
              <Anchor href={feedback.link.href}>{feedback.link.label}</Anchor>
            </>
          )}
        </SectionMessage>
      </Box>
    );
  }
  return (
    <Box role="status" aria-live="polite">
      <SectionMessage appearance="success" testId="setup-feedback-success">
        {feedback.text}
        {feedback.link && (
          <>
            {' '}
            <Anchor href={feedback.link.href}>{feedback.link.label}</Anchor>
          </>
        )}
      </SectionMessage>
    </Box>
  );
}

function SetupHeader() {
  return (
    <PageHeader
      breadcrumbs={
        <Breadcrumbs>
          <BreadcrumbsItem href="#/floor" text="Durga" />
          <BreadcrumbsItem href="#/setup" text="Setup" />
        </Breadcrumbs>
      }
    >
      Setup
    </PageHeader>
  );
}

export interface SetupViewProps {
  setup: SetupData;
  busy: SetupAction | null;
  feedback: Partial<Record<SetupAction, SetupFeedback>>;
  onAddSample: () => void;
  onStartRun: () => void;
  onDecisions: () => void;
}

export function SetupView({ setup, busy, feedback, onAddSample, onStartRun, onDecisions }: SetupViewProps) {
  const head = {
    cells: [
      { key: 'service', content: 'Service' },
      { key: 'status', content: 'Status' },
      { key: 'detail', content: 'Detail' },
      { key: 'checked', content: 'Checked' },
    ],
  };
  const rows = setup.connections.map((c) => ({
    key: c.id,
    cells: [
      { key: 'service', content: <Text weight="medium">{c.name}</Text> },
      { key: 'status', content: <Lozenge appearance={STATE_APPEARANCE[c.state]}>{STATE_WORD[c.state]}</Lozenge> },
      { key: 'detail', content: c.url ? (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <span>{c.detail}</span>
          <Button appearance="subtle" spacing="compact" onClick={() => openLink(c.url)}>Open the shop</Button>
        </Inline>
      ) : c.detail },
      { key: 'checked', content: c.checkedAt ? `checked ${formatTime(c.checkedAt)}` : '' },
    ],
  }));

  return (
    <Box xcss={page}>
      <Stack space="space.300">
        <SetupHeader />

        <Stack as="ol" space="space.200" xcss={steps}>
          <Box as="li" xcss={card}>
            <Inline space="space.200" alignBlock="start">
              <Badge appearance="neutral">{1}</Badge>
              <Stack space="space.100" grow="fill">
                <Heading size="small" as="h2">Add sample complaints</Heading>
                <Text color="color.text.subtle">Seed the shop with a few real-looking complaints to fix.</Text>
                <Inline>
                  <Button
                    appearance="default"
                    testId="add-sample-data"
                    isDisabled={busy !== null}
                    onClick={onAddSample}
                  >
                    {busy === 'sample' ? 'Adding…' : 'Add sample complaints'}
                  </Button>
                </Inline>
                {feedback.sample && <FeedbackLine feedback={feedback.sample} />}
              </Stack>
            </Inline>
          </Box>

          <Box as="li" xcss={card}>
            <Inline space="space.200" alignBlock="start">
              <Badge appearance="neutral">{2}</Badge>
              <Stack space="space.100" grow="fill">
                <Heading size="small" as="h2">Start a run</Heading>
                <Text color="color.text.subtle">
                  Durga reads the open customer requests you can edit and groups them into problems.
                </Text>
                <Inline>
                  <Button
                    appearance="primary"
                    testId="start-run"
                    isDisabled={busy !== null}
                    onClick={onStartRun}
                  >
                    {busy === 'run' ? 'Starting…' : 'Start a run'}
                  </Button>
                </Inline>
                {feedback.run && <FeedbackLine feedback={feedback.run} />}
              </Stack>
            </Inline>
          </Box>

          <Box as="li" xcss={card}>
            <Inline space="space.200" alignBlock="start">
              <Badge appearance="neutral">{3}</Badge>
              <Stack space="space.100" grow="fill">
                <Heading size="small" as="h2">Swipe</Heading>
                <Text color="color.text.subtle">Answer the questions that wait for a person.</Text>
                <Inline>
                  <Button appearance="primary" testId="go-decisions" onClick={onDecisions}>
                    Open decisions
                  </Button>
                </Inline>
              </Stack>
            </Inline>
          </Box>

          <Box as="li" xcss={card}>
            <Inline space="space.200" alignBlock="start">
              <Badge appearance="neutral">{4}</Badge>
              <Stack space="space.100" grow="fill">
                <Heading size="small" as="h2">Watch the recorded run</Heading>
                <Text color="color.text.subtle">A replay of the newest finished run, labelled as recorded.</Text>
                <Inline>
                  <LinkButton appearance="default" href="#/recorded" testId="open-recorded">
                    Watch the recorded run
                  </LinkButton>
                </Inline>
              </Stack>
            </Inline>
          </Box>
        </Stack>

        <Stack space="space.100">
          <Heading size="small" as="h2">Connections</Heading>
          <DynamicTable
            head={head}
            rows={rows}
            rowsPerPage={Math.max(rows.length, 1)}
            label="Connections"
            testId="connections-table"
          />
        </Stack>

        <Text as="p" color="color.text.subtle">
          Don't enter private information. The sample shop's code is public.
        </Text>
      </Stack>
    </Box>
  );
}

export function Setup() {
  const { refresh } = useApp();
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<SetupAction | null>(null);
  const [feedback, setFeedback] = useState<Partial<Record<SetupAction, SetupFeedback>>>({});

  const load = useCallback(async () => {
    const reply = await call('getSetup', {});
    if (reply.ok) { setSetup(reply.data); setError(null); }
    else setError(reply.error.message);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = useCallback(async (action: SetupAction) => {
    setBusy(action);
    setFeedback((prev) => {
      const next = { ...prev };
      delete next[action];
      return next;
    });
    const send = () => (action === 'sample' ? call('addSampleData', {}) : call('startRun', {}));
    const result = await runSetupAction(action, send);
    setFeedback((prev) => ({ ...prev, [action]: result.feedback }));
    try {
      if (result.ok) await Promise.all([load(), refresh()]);
    } finally {
      setBusy(null);
    }
  }, [load, refresh]);

  if (loading) {
    return (
      <Box xcss={page}>
        <Stack space="space.200">
          <SetupHeader />
          <Inline space="space.100" alignBlock="center" role="status" aria-live="polite">
            <Spinner size="small" label="Loading setup" />
            <Text color="color.text.subtle">Loading setup…</Text>
          </Inline>
        </Stack>
      </Box>
    );
  }
  if (error) {
    return (
      <Box xcss={page}>
        <Stack space="space.200">
          <SetupHeader />
          <Box role="alert" testId="error-state">
            <SectionMessage appearance="error" title="Something went wrong.">
              {error}
            </SectionMessage>
          </Box>
        </Stack>
      </Box>
    );
  }
  if (!setup) {
    return (
      <Box xcss={page}>
        <Stack space="space.200">
          <SetupHeader />
          <EmptyState header="Setup is not available." testId="empty-state" />
        </Stack>
      </Box>
    );
  }

  return (
    <SetupView
      setup={setup}
      busy={busy}
      feedback={feedback}
      onAddSample={() => void run('sample')}
      onStartRun={() => void run('run')}
      onDecisions={() => navigate('#/decisions')}
    />
  );
}
