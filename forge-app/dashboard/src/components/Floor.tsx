// The floor plan: eight rooms around a corridor, and the header above it.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Overview, Reply } from '../../../../contracts/api.ts';
import type { Department, Handoff, Run } from '../../../../contracts/types.ts';
import { Box, Grid, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import Heading from '@atlaskit/heading';
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import EmptyState from '@atlaskit/empty-state';
import PageHeader from '@atlaskit/page-header';
import Breadcrumbs, { BreadcrumbsItem } from '@atlaskit/breadcrumbs';
import { useApp } from '../store.tsx';
import {
  isActive, JOB_WORDS, rejectReason, runRooms, stageInWords,
} from '../stage.ts';
import { elapsed, formatTime } from '../format.ts';
import { call } from '../api.ts';
import { navigate } from '../routes.ts';
import { runLozenge, workLozenge } from '../lozenge.ts';
import { Loading, ErrorState, Commit, StopReason } from './common.tsx';
import { RoomPanel } from './RoomPanel.tsx';
import { RunContextBlock } from './Context.tsx';

interface RoomPos { col: number; row: 'top' | 'bottom' }
const POS = {
  support: { col: 0, row: 'top' }, product: { col: 1, row: 'top' },
  design: { col: 2, row: 'top' }, engineering: { col: 3, row: 'top' },
  quality: { col: 3, row: 'bottom' }, security: { col: 2, row: 'bottom' },
  release: { col: 1, row: 'bottom' }, operations: { col: 0, row: 'bottom' },
} as const satisfies Record<Department, RoomPos>;
const TOP_ROW: Department[] = ['support', 'product', 'design', 'engineering'];
const BOTTOM_ROW: Department[] = ['operations', 'release', 'security', 'quality'];

interface RoomInfo {
  maker: Handoff | null;
  checker: Handoff | null;
  active: boolean;
  last: Handoff | null;
}

function roomInfo(run: Run | null, department: Department): RoomInfo {
  if (!run) return { maker: null, checker: null, active: false, last: null };
  const hs = run.handoffs.filter((h) => h.department === department);
  const maker = hs.filter((h) => h.role === 'maker').at(-1) ?? null;
  const checker = hs.filter((h) => h.role === 'checker').at(-1) ?? null;
  const last = hs.at(-1) ?? null;
  const active = runRooms(run).includes(department);
  return { maker, checker, active, last };
}

const roomCard = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.large',
  padding: 'space.200',
  color: 'color.text',
  font: 'font.body',
});

const roomCardActive = xcss({
  borderColor: 'color.border.selected',
  borderWidth: 'border.width.selected',
});

const roomInteractive = xcss({
  cursor: 'pointer',
  ':hover': {
    backgroundColor: 'elevation.surface.raised.hovered',
  },
  ':focus-visible': {
    outlineColor: 'color.border.focused',
    outlineWidth: 'border.width.focused',
    outlineStyle: 'solid',
    outlineOffset: 'space.025',
  },
});

const corridor = xcss({
  position: 'relative',
  paddingBlock: 'space.150',
  paddingInline: 'space.200',
  backgroundColor: 'color.background.neutral',
  borderRadius: 'radius.large',
});

const desk = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  paddingBlock: 'space.050',
  paddingInline: 'space.100',
});

const memoryDesk = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  paddingBlock: 'space.100',
  paddingInline: 'space.150',
  maxWidth: '560px',
});

const tagWrapper = xcss({
  position: 'absolute',
  zIndex: 'card',
  transform: 'translate(-50%, -50%)',
  display: 'inline-flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 'space.050',
  pointerEvents: 'none',
  transition: 'left 700ms ease, top 700ms ease',
  '@media (prefers-reduced-motion: reduce)': {
    transition: 'none',
  },
});

const judgeLine = xcss({
  alignSelf: 'flex-start',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.small',
  paddingInline: 'space.100',
  backgroundColor: 'color.background.neutral',
});

const footStyle = xcss({
  marginTop: 'space.300',
});

function modelOf(handoff: Handoff | null, active: boolean): string {
  return handoff?.use?.model ?? handoff?.use?.family ?? (active ? '…' : '—');
}

function Room({ run, department, onOpen }: { run: Run | null; department: Department; onOpen: () => void }) {
  const info = roomInfo(run, department);
  const idle = !info.maker && !info.checker && !info.active;
  const state = info.active ? 'working' : idle ? 'idle' : 'done';
  const outcomeKey = info.active ? 'working' : info.last?.outcome ?? null;
  const outcome = outcomeKey ? workLozenge(outcomeKey) : null;
  const job = info.active && run ? JOB_WORDS[run.stage] : null;

  return (
    <Box
      xcss={[roomCard, info.active && roomCardActive, run ? roomInteractive : undefined]}
      testId={`room-${department}`}
      role="button"
      tabIndex={run ? 0 : undefined}
      aria-label={`${department} room`}
      aria-disabled={!run}
      {...({ 'data-state': state } as Record<string, string>)}
      onClick={run ? onOpen : undefined}
      onKeyDown={run ? (e: ReactKeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      } : undefined}
    >
      <Stack space="space.100">
        <Heading size="xsmall">{department[0]?.toUpperCase()}{department.slice(1)}</Heading>
        <Stack space="space.025">
          <Text as="span" color="color.text.subtle" size="small">
            {`Maker ${modelOf(info.maker, info.active)}`}
          </Text>
          <Text as="span" color="color.text.subtle" size="small">
            {`Checker ${modelOf(info.checker, info.active)}`}
          </Text>
        </Stack>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {outcome ? (
            <Lozenge appearance={outcome.appearance}>{outcome.text}</Lozenge>
          ) : (
            <Text as="span" color="color.text.subtle" size="small">Idle</Text>
          )}
          {job && <Text as="span" color="color.text.subtle" size="small">{job}</Text>}
        </Inline>
        {info.last && (
          <Text as="span" color="color.text.subtlest" size="small">
            {elapsed(info.last.startedAt, info.last.endedAt)}
          </Text>
        )}
      </Stack>
    </Box>
  );
}

function Tag({ run }: { run: Run }) {
  const rooms = runRooms(run);
  const rejected = rejectReason(run);
  const label = run.issueKey ?? `#${run.number}`;
  return (
    <>
      {rooms.map((d) => {
        const pos = POS[d];
        const style = {
          left: `${((pos.col + 0.5) / 4) * 100}%`,
          top: pos.row === 'top' ? '0%' : '100%',
        } as CSSProperties;
        return (
          <Box key={d} xcss={tagWrapper} style={style} testId="work-tag">
            <Lozenge appearance="inprogress">{label}</Lozenge>
            {rejected && (
              <Text as="span" color="color.text.danger" size="small">{rejected}</Text>
            )}
          </Box>
        );
      })}
    </>
  );
}

function CorridorDesk({ name }: { name: string }) {
  return (
    <Box xcss={desk}>
      <Text as="span" color="color.text.subtle" size="small" weight="medium">{name}</Text>
    </Box>
  );
}

function MemoryDesk({ run }: { run: Run | null }) {
  return (
    <Box xcss={memoryDesk} testId="memory-desk">
      <Stack space="space.050">
        <Text as="span" color="color.text.subtle" size="small" weight="semibold">Memory</Text>
        {run ? <RunContextBlock runId={run.id} compact /> : <Text as="span" color="color.text.subtle" size="small">No run yet</Text>}
      </Stack>
    </Box>
  );
}

/** The lines the Floor shows when a judge button was used: what happened and what must happen next. */
export function judgeLines(run: Run): string[] {
  const lines: string[] = [];
  const b = run.judge?.breakIt;
  if (b) {
    lines.push(b.commit
      ? `A judge put the customer's bug back (commit ${b.commit.slice(0, 7)}). Quality must refuse it.`
      : "A judge put the customer's bug back (commit is being prepared). Quality must refuse it.");
  }
  const d = run.judge?.badRelease;
  if (d) {
    lines.push(d.commit
      ? `A judge put a bad version live (commit ${d.commit.slice(0, 7)}). Operations must undo it.`
      : 'A judge put a bad version live (commit is being prepared). Operations must undo it.');
  }
  return lines;
}

export type FloorAction = 'stopRun' | 'breakIt' | 'badRelease' | 'resume';
export type JudgeAction = 'breakIt' | 'badRelease';
export interface FloorFeedback { tone: 'ok' | 'error'; text: string }

/** Turn the judge-button reply into words: the refusal, or what was asked for. */
export function judgeActionFeedback(action: JudgeAction, reply: Reply<Run>): FloorFeedback {
  if (!reply.ok) return { tone: 'error', text: reply.error.message };
  return action === 'breakIt'
    ? { tone: 'ok', text: "Break it requested. A judge is putting the customer's bug back for Quality to refuse." }
    : { tone: 'ok', text: 'Bad release requested. A judge is putting a bad version live for Operations to undo.' };
}

function FloorPlan({ run, onOpen }: { run: Run | null; onOpen: (d: Department) => void }) {
  return (
    <Stack space="space.150">
      <Grid templateColumns="repeat(4, minmax(0, 1fr))" gap="space.100">
        {TOP_ROW.map((d) => <Room key={d} run={run} department={d} onOpen={() => onOpen(d)} />)}
      </Grid>
      <Box xcss={corridor}>
        <Inline space="space.200" alignBlock="center" shouldWrap grow="fill">
          <Text as="span" color="color.text.subtlest" size="small">Corridor</Text>
          <Inline space="space.100" alignBlock="stretch" alignInline="end" shouldWrap grow="fill">
            <MemoryDesk run={run} />
            <CorridorDesk name="Chief of Staff" />
          </Inline>
        </Inline>
        {run && <Tag run={run} />}
      </Box>
      <Grid templateColumns="repeat(4, minmax(0, 1fr))" gap="space.100">
        {BOTTOM_ROW.map((d) => <Room key={d} run={run} department={d} onOpen={() => onOpen(d)} />)}
      </Grid>
    </Stack>
  );
}

export interface FloorHeaderViewProps {
  run: Run | null;
  overview: Overview | null;
  busy: FloorAction | null;
  confirm: JudgeAction | null;
  feedback: FloorFeedback | null;
  onStop?: () => void;
  /** Sends a blocked run back to work from the step that stopped. */
  onResume?: () => void;
  onBreak?: () => void;
  onConfirmBreak?: () => void;
  onBad?: () => void;
  onConfirmBad?: () => void;
  onCancel?: () => void;
}

function FloorBreadcrumbs() {
  return (
    <Breadcrumbs label="Breadcrumbs">
      <BreadcrumbsItem href="#/floor" text="Durga" />
      <BreadcrumbsItem href="#/floor" text="Floor" />
    </Breadcrumbs>
  );
}

/** The Floor header without state or network calls, so every button state can be checked as rendered text. */
export function FloorHeaderView({
  run, overview, busy, confirm, feedback,
  onStop, onResume, onBreak, onConfirmBreak, onBad, onConfirmBad, onCancel,
}: FloorHeaderViewProps) {
  if (!run) {
    return (
      <PageHeader
        breadcrumbs={<FloorBreadcrumbs />}
        actions={
          <Button appearance="primary" onClick={() => navigate('#/setup')}>
            Set up the first run
          </Button>
        }
        bottomBar={
          <Text as="p" color="color.text.subtle">
            Add the sample complaints in Setup. You'll pick one, then swipe twice.
          </Text>
        }
      >
        Nothing is running
      </PageHeader>
    );
  }

  const limit = overview?.limits;
  const capped = limit ? limit.runsToday >= limit.runsPerDay : false;
  const breakIt = overview?.breakIt ?? { enabled: false, reason: 'Break it is not available right now.' };
  const bad = overview?.badRelease ?? { enabled: false, reason: 'Bad release is not available right now.' };
  const lines = judgeLines(run);
  const hasActions = Boolean(onStop || onResume || onBreak || onBad || onConfirmBreak || onConfirmBad || onCancel);
  const breakConfirming = hasActions && confirm === 'breakIt' && busy === null;
  const badConfirming = hasActions && confirm === 'badRelease' && busy === null;
  const status = runLozenge(run.status);

  return (
    <Stack space="space.150">
      <PageHeader
        breadcrumbs={<FloorBreadcrumbs />}
        actions={hasActions ? (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Button
              appearance="default"
              testId="stop-run"
              isDisabled={busy !== null || !isActive(run.status)}
              onClick={onStop}
            >
              {busy === 'stopRun' ? 'Stopping…' : 'Stop'}
            </Button>
            {run.status === 'blocked' && onResume && (
              <Button
                appearance="primary"
                testId="resume-run"
                isDisabled={busy !== null}
                onClick={onResume}
                title="Go on from the step that stopped. Every check is asked again."
              >
                {busy === 'resume' ? 'Resuming…' : 'Resume'}
              </Button>
            )}
            {breakConfirming ? (
              <Inline space="space.100" alignBlock="center" role="group" aria-label="Break it">
                <Text as="span" size="small">Put the customer's bug back to test Quality? The live shop is untouched.</Text>
                <Button appearance="primary" testId="confirm-break-it" autoFocus onClick={onConfirmBreak}>Yes</Button>
                <Button appearance="default" onClick={onCancel}>No</Button>
              </Inline>
            ) : (
              <Button
                appearance="default"
                testId="break-it"
                isDisabled={busy !== null || !breakIt.enabled}
                aria-describedby={!breakIt.enabled && breakIt.reason ? 'break-it-reason' : undefined}
                title={breakIt.reason || undefined}
                onClick={onBreak}
              >
                {busy === 'breakIt' ? 'Breaking it…' : 'Break it'}
              </Button>
            )}
            {badConfirming ? (
              <Inline space="space.100" alignBlock="center" role="group" aria-label="Bad release">
                <Text as="span" size="small">Ship a version that skipped Durga so Operations must undo it? The live shop will change.</Text>
                <Button appearance="primary" testId="confirm-bad-release" autoFocus onClick={onConfirmBad}>Yes</Button>
                <Button appearance="default" onClick={onCancel}>No</Button>
              </Inline>
            ) : (
              <Button
                appearance="default"
                testId="bad-release"
                isDisabled={busy !== null || !bad.enabled}
                aria-describedby={!bad.enabled && bad.reason ? 'bad-release-reason' : undefined}
                title={bad.reason || undefined}
                onClick={onBad}
              >
                {busy === 'badRelease' ? 'Sending bad release…' : 'Bad release'}
              </Button>
            )}
          </Inline>
        ) : undefined}
        bottomBar={
          <Stack space="space.100">
            <Box aria-live="polite">
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Lozenge appearance={status.appearance}>{status.text}</Lozenge>
                {stageInWords(run) !== status.text && (
                  <Text as="span" color="color.text.subtle">{stageInWords(run)}</Text>
                )}
                <Text as="span" color="color.text.subtle">{`Attempt ${run.attempt}`}</Text>
                {run.recorded && (
                  <Lozenge appearance="new" testId="recorded-label">Recorded run</Lozenge>
                )}
              </Inline>
            </Box>
            {lines.map((line, i) => (
              <Box key={i} as="span" xcss={judgeLine} testId="judge-line">
                <Text as="span" weight="medium">{line}</Text>
              </Box>
            ))}
            {capped && (
              <Text as="p" color="color.text.danger" size="small" testId="limit-note">Daily cap reached.</Text>
            )}
            {hasActions && !breakIt.enabled && breakIt.reason ? (
              <Text as="p" color="color.text.subtle" size="small" testId="break-it-reason" id="break-it-reason">{breakIt.reason}</Text>
            ) : null}
            {hasActions && !bad.enabled && bad.reason ? (
              <Text as="p" color="color.text.subtle" size="small" testId="bad-release-reason" id="bad-release-reason">{bad.reason}</Text>
            ) : null}
            {feedback && (
              <Box
                testId="judge-feedback"
                role={feedback.tone === 'error' ? 'alert' : 'status'}
                aria-live={feedback.tone === 'error' ? undefined : 'polite'}
              >
                <Text as="span" color={feedback.tone === 'error' ? 'color.text.danger' : 'color.text.success'} weight="medium">
                  {feedback.text}
                </Text>
              </Box>
            )}
          </Stack>
        }
      >
        {run.title}
      </PageHeader>
      <StopReason run={run} />
    </Stack>
  );
}

function FloorHeader({ run }: { run: Run | null }) {
  const { overview, refresh } = useApp();
  const [busy, setBusy] = useState<FloorAction | null>(null);
  const [confirm, setConfirm] = useState<JudgeAction | null>(null);
  const [feedback, setFeedback] = useState<FloorFeedback | null>(null);

  const act = async (key: FloorAction, payload: { runId: string }) => {
    setBusy(key);
    setFeedback(null);
    try {
      const reply = await call(key, payload);
      if (key === 'resume') {
        setFeedback(reply.ok ? { tone: 'ok', text: 'Resumed. Durga goes on from the step that stopped.' } : { tone: 'error', text: reply.error.message });
      } else if (key === 'stopRun') {
        if (!reply.ok) setFeedback({ tone: 'error', text: reply.error.message });
      } else {
        setFeedback(judgeActionFeedback(key, reply));
      }
    } finally {
      setBusy(null);
      setConfirm(null);
      await refresh();
    }
  };

  const stop = () => { if (run) void act('stopRun', { runId: run.id }); };
  const resume = () => { if (run) void act('resume', { runId: run.id }); };
  const confirmBreak = () => { if (run) void act('breakIt', { runId: run.id }); };
  const confirmBad = () => { if (run) void act('badRelease', { runId: run.id }); };

  return (
    <FloorHeaderView
      run={run}
      overview={overview}
      busy={busy}
      confirm={confirm}
      feedback={feedback}
      onStop={stop}
      onResume={resume}
      onBreak={() => setConfirm('breakIt')}
      onConfirmBreak={confirmBreak}
      onBad={() => setConfirm('badRelease')}
      onConfirmBad={confirmBad}
      onCancel={() => setConfirm(null)}
    />
  );
}

export function Floor() {
  const { overview, loading, error } = useApp();
  const [selected, setSelected] = useState<Department | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  const run = overview?.current ?? null;

  const openRoom = (d: Department) => {
    triggerRef.current = document.activeElement as HTMLElement | null;
    setSelected(d);
  };
  const closePanel = () => {
    setSelected(null);
    triggerRef.current?.focus();
  };

  if (loading) return <Box padding="space.200"><Loading label="Loading the floor" /></Box>;
  if (error && !run) return <Box padding="space.200"><ErrorState message={error} /></Box>;

  return (
    <Stack space="space.200">
      <FloorHeader run={run} />
      <Box testId="floor">
        <FloorPlan run={run} onOpen={openRoom} />
      </Box>
      {selected && run && (
        <RoomPanel run={run} department={selected} onClose={closePanel} />
      )}
      <Box xcss={footStyle}>
        <Text as="span" color="color.text.subtle" size="small">
          {run && run.commit ? <>Commit <Commit hash={run.commit} /></> : null}
          {run && run.updatedAt ? <>{run.commit ? ' · ' : ''}Updated {formatTime(run.updatedAt)}</> : null}
        </Text>
      </Box>
    </Stack>
  );
}

export type RecordedFloorState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'empty' }
  | { kind: 'run'; run: Run };

/** The recorded run page without fetching, so every state can be checked as rendered text. */
export function RecordedFloorView({ state }: { state: RecordedFloorState }) {
  const [selected, setSelected] = useState<Department | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  if (state.kind === 'loading') {
    return <Box padding="space.200"><Loading label="Loading the recorded run" /></Box>;
  }
  if (state.kind === 'error') {
    return <Box padding="space.200"><ErrorState message={state.message} /></Box>;
  }
  if (state.kind === 'empty') {
    return (
      <EmptyState
        header="No recorded run yet"
        description="A recorded run appears here after Durga finishes its first run."
        testId="empty-state"
      />
    );
  }

  const run = state.run;
  const openRoom = (d: Department) => {
    triggerRef.current = document.activeElement as HTMLElement | null;
    setSelected(d);
  };
  const closePanel = () => {
    setSelected(null);
    triggerRef.current?.focus();
  };

  return (
    <Stack space="space.200">
      <SectionMessage appearance="information" testId="recorded-note">
        {`Recorded run. This is a replay of run ${run.number}, which finished earlier. Nothing here can change or ship.`}
      </SectionMessage>
      <FloorHeaderView
        run={run}
        overview={null}
        busy={null}
        confirm={null}
        feedback={null}
      />
      <Box testId="floor">
        <FloorPlan run={run} onOpen={openRoom} />
      </Box>
      {selected && (
        <RoomPanel run={run} department={selected} onClose={closePanel} />
      )}
      <Box xcss={footStyle}>
        <Text as="span" color="color.text.subtle" size="small">
          {run.commit ? <>Commit <Commit hash={run.commit} /></> : null}
          {run.updatedAt ? <>{run.commit ? ' · ' : ''}Updated {formatTime(run.updatedAt)}</> : null}
        </Text>
      </Box>
    </Stack>
  );
}

export function RecordedFloor() {
  const [state, setState] = useState<RecordedFloorState>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    void call('getRecordedRun', {}).then((reply) => {
      if (!live) return;
      if (!reply.ok) setState({ kind: 'error', message: reply.error.message });
      else if (!reply.data) setState({ kind: 'empty' });
      else setState({ kind: 'run', run: reply.data });
    });
    return () => { live = false; };
  }, []);
  return <RecordedFloorView state={state} />;
}
