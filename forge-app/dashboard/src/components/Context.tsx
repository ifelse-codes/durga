// Owner, team and goal behind the run's problem. Reads getContext and shows
// plain words for loading, empty and unavailable states.
import { useEffect, useState, type ReactNode } from 'react';
import type { ContextGoal, RunContext } from '../../../../contracts/api.ts';
import { Anchor, Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import { call } from '../api.ts';
import { isSafeUrl, openLink } from '../links.ts';
import { Loading } from './common.tsx';

export type ContextState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; context: RunContext }
  | { status: 'error'; message: string };

const factRow = xcss({
  display: 'grid',
  gridTemplateColumns: '80px minmax(0, 1fr)',
  gap: 'space.100',
  alignItems: 'baseline',
});

export function useRunContext(runId: string | null): ContextState {
  const [state, setState] = useState<ContextState>(() => (runId ? { status: 'loading' } : { status: 'idle' }));

  useEffect(() => {
    if (!runId) {
      setState({ status: 'idle' });
      return;
    }
    let live = true;
    setState({ status: 'loading' });
    void (async () => {
      const reply = await call('getContext', { runId });
      if (!live) return;
      if (reply.ok) setState({ status: 'ready', context: reply.data });
      else setState({ status: 'error', message: reply.error.message });
    })();
    return () => { live = false; };
  }, [runId]);

  return state;
}

function GoalLink({ goal }: { goal: ContextGoal }) {
  const url = isSafeUrl(goal.url) ? goal.url : null;
  if (!url) return <>{goal.name}</>;
  return (
    <Anchor
      href={url}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => {
        e.preventDefault();
        openLink(url);
      }}
    >
      {goal.name}
    </Anchor>
  );
}

function Fact({ label, children, compact }: { label: string; children: ReactNode; compact: boolean }) {
  const labelNode = <Text as="span" color="color.text.subtle" size="small">{label}</Text>;
  const valueNode = <Box as="span">{children}</Box>;
  if (compact) {
    return <Inline space="space.050" alignBlock="baseline">{labelNode}{valueNode}</Inline>;
  }
  return <Box xcss={factRow}>{labelNode}{valueNode}</Box>;
}

export function ContextView({ state, compact = false }: { state: ContextState; compact?: boolean }) {
  if (state.status === 'idle') return null;
  if (state.status === 'loading') {
    return <Loading label="Loading context" />;
  }
  if (state.status === 'error') {
    return (
      <Box role="alert">
        <Text as="span" color="color.text.danger" size="small">{state.message}</Text>
      </Box>
    );
  }

  const { context } = state;
  const empty = context.available && context.teams.length === 0 && context.goals.length === 0;

  const facts = [
    {
      label: 'Owner',
      value: context.owner ? context.owner.name : 'Not known',
    },
    {
      label: 'Team',
      value: context.teams.length > 0
        ? context.teams.map((team, index) => (
          <span key={team.id}>
            {index > 0 ? ', ' : ''}
            {team.name}
          </span>
        ))
        : 'Not linked',
    },
    {
      label: 'Goal',
      value: context.goals.length > 0
        ? context.goals.map((goal, index) => (
          <span key={goal.id}>
            {index > 0 ? ', ' : ''}
            <GoalLink goal={goal} />
          </span>
        ))
        : 'Not linked',
    },
  ];

  const factsBlock = compact ? (
    <Inline space="space.150" rowSpace="space.050" alignBlock="center" shouldWrap testId="run-context">
      {facts.map((fact) => (
        <Fact key={fact.label} label={fact.label} compact>{fact.value}</Fact>
      ))}
    </Inline>
  ) : (
    <Stack space="space.050" testId="run-context">
      {facts.map((fact) => (
        <Fact key={fact.label} label={fact.label} compact={false}>{fact.value}</Fact>
      ))}
    </Stack>
  );

  return (
    <Stack space="space.050">
      {factsBlock}
      {!context.available && (
        <Text as="span" color="color.text.danger" size="small">
          {context.reason || 'Teamwork Graph is not available right now.'}
        </Text>
      )}
      {empty && (
        <Text as="span" color="color.text.subtle" size="small">No team or goal is linked yet.</Text>
      )}
    </Stack>
  );
}

export function RunContextBlock({ runId, compact = false }: { runId: string | null; compact?: boolean }) {
  const state = useRunContext(runId);
  return <ContextView state={state} compact={compact} />;
}
