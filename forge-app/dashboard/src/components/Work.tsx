// Work: a list of runs, then one run as a timeline from complaint to reply.
import { useEffect, useId, useState } from 'react';
import type { RunSummary } from '../../../../contracts/api.ts';
import type { Department, Handoff, Link, Run } from '../../../../contracts/types.ts';
import Breadcrumbs, { BreadcrumbsItem } from '@atlaskit/breadcrumbs';
import Button from '@atlaskit/button/new';
import DynamicTable from '@atlaskit/dynamic-table';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import PageHeader from '@atlaskit/page-header';
import SectionMessage from '@atlaskit/section-message';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import { call } from '../api.ts';
import { useRun } from '../store.tsx';
import { formatCost, formatDateTime, formatTokens } from '../format.ts';
import { navigate } from '../routes.ts';
import { workLozenge, runLozenge } from '../lozenge.ts';
import { shortCommit } from '../derived.ts';
import { summaryStage } from '../stage.ts';
import { Loading, Empty, ErrorState, LinkButton, StopReason } from './common.tsx';
import { RunContextBlock } from './Context.tsx';

const PRODUCTS = ['jira', 'jsm', 'confluence', 'bitbucket', 'loom', 'shop'] as const;
const PRODUCT_NAMES: Record<string, string> = {
  jira: 'Jira', jsm: 'Jira Service Management', confluence: 'Confluence',
  bitbucket: 'Bitbucket', loom: 'Loom', shop: 'The demo shop',
};

const OUTCOME_WORDS: Record<Handoff['outcome'], string> = {
  working: 'Working',
  accepted: 'Accepted',
  rejected: 'Rejected',
  error: 'Error',
};

export const PRODUCED_LIMIT = 4000;

const card = xcss({
  padding: 'space.200',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  backgroundColor: 'elevation.surface.raised',
});

const detailPanel = xcss({
  padding: 'space.100',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  backgroundColor: 'color.background.neutral',
});

function WorkBreadcrumbs({ runNumber }: { runNumber?: number }) {
  return (
    <Breadcrumbs>
      <BreadcrumbsItem href="#/floor" text="Durga" />
      {runNumber === undefined
        ? <BreadcrumbsItem text="Work" />
        : <BreadcrumbsItem href="#/work" text="Work" />}
      {runNumber !== undefined && <BreadcrumbsItem text={`Run ${runNumber}`} />}
    </Breadcrumbs>
  );
}

export function RunTable({ runs }: { runs: RunSummary[] }) {
  const head = {
    cells: [
      { key: 'run', content: 'Run' },
      { key: 'title', content: 'Title' },
      { key: 'status', content: 'Status' },
      { key: 'stage', content: 'Stage' },
      { key: 'started', content: 'Started' },
    ],
  };
  const rows = runs.map((r) => {
    const status = runLozenge(r.status);
    const open = () => navigate(`#/work/${r.id}`);
    return {
      key: r.id,
      testId: `run-row-${r.id}`,
      onClick: open,
      cells: [
        { key: 'run', content: <Text weight="medium">{`#${r.number}`}</Text> },
        {
          key: 'title',
          content: (
            <Stack space="space.050">
              <a href={`#/work/${r.id}`} onClick={(e) => { e.preventDefault(); open(); }}>{r.title}</a>
              {r.recorded && <Text testId="recorded-label">Recorded run</Text>}
            </Stack>
          ),
        },
        { key: 'status', content: <Lozenge appearance={status.appearance}>{status.text}</Lozenge> },
        { key: 'stage', content: <Text>{summaryStage(r)}</Text> },
        { key: 'started', content: <Text>{formatDateTime(r.startedAt)}</Text> },
      ],
    };
  });
  return <DynamicTable head={head} rows={rows} label="Runs" testId="runs-table" />;
}

function RunList() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const reply = await call('listRuns', {});
      if (!live) return;
      if (reply.ok) { setRuns(reply.data); setError(null); }
      else setError(reply.error.message);
      setLoading(false);
    })();
    return () => { live = false; };
  }, []);

  if (loading) return <Loading label="Loading runs" />;
  if (error) return <ErrorState message={error} />;
  if (!runs || runs.length === 0) return <Empty>No runs yet. Start one in Setup.</Empty>;

  return <RunTable runs={runs} />;
}

function groupedLinks(run: Run): Link[] {
  const all: Link[] = [...run.links, ...run.complaints.map((c) => ({ product: 'jira' as const, label: c.issueKey, url: c.url }))];
  for (const h of run.handoffs) all.push(...h.links);
  return all.filter((l) => l.url.startsWith('https:'));
}

function departmentWord(department: Department): string {
  return department[0]!.toUpperCase() + department.slice(1);
}

function roleWord(role: Handoff['role']): string {
  return role === 'maker' ? 'Maker' : 'Checker';
}

/** A timeline row's label comes from the handoff's department and role only. */
export function handoffTitle(handoff: Handoff): string {
  return `${departmentWord(handoff.department)} · ${roleWord(handoff.role)}`;
}

type TimelineStep =
  | { kind: 'handoff'; title: string; detail: string; at: string | null; handoff: Handoff }
  | { kind: 'event'; title: string; detail: string; at: string | null };

export function timelineSteps(run: Run): TimelineStep[] {
  const complaint = run.complaints[0];
  const problem = run.problems.find((p) => p.id === run.chosenProblemId);
  const proof = run.proofs.at(-1) ?? null;
  const review = run.reviews.at(-1) ?? null;
  const security = run.security.at(-1) ?? null;
  const shipCard = run.cards.filter((c) => c.kind === 'ship').at(-1) ?? null;
  const release = run.releases.at(-1) ?? null;

  const steps: TimelineStep[] = [];
  if (complaint) steps.push({ kind: 'event', title: 'Complaint', detail: `${complaint.issueKey} — ${complaint.summary}`, at: run.startedAt });
  if (problem) steps.push({ kind: 'event', title: 'Problem chosen', detail: problem.title, at: null });
  for (const h of run.handoffs) {
    steps.push({ kind: 'handoff', title: handoffTitle(h), detail: h.produced || h.received, at: h.endedAt ?? h.startedAt, handoff: h });
  }
  if (proof) steps.push({ kind: 'event', title: 'Proof', detail: `${proof.checks.length} checks, ${proof.pramanVersion}`, at: proof.provedAt });
  if (review) steps.push({ kind: 'event', title: 'Review', detail: review.verdict === 'ACCEPT' ? 'Accepted' : 'Rejected', at: null });
  if (security) steps.push({ kind: 'event', title: 'Security', detail: security.clear ? 'Clear' : `${security.findings.length} finding(s)`, at: null });
  if (shipCard?.answer) steps.push({ kind: 'event', title: 'Approval', detail: shipCard.answer.choiceId === 'ship' ? 'Ship' : 'Hold', at: shipCard.answer.at });
  if (release) steps.push({ kind: 'event', title: 'Release', detail: `live at commit ${shortCommit(release.commit)}`, at: release.liveAt });

  return steps;
}

/** Everything behind one handoff row: outcome, refusal reason, output, model use and links. */
export function HandoffDetails({ handoff }: { handoff: Handoff }) {
  const [showAll, setShowAll] = useState(false);
  const produced = handoff.produced ?? '';
  const truncated = produced.length > PRODUCED_LIMIT && !showAll;
  const shown = truncated ? produced.slice(0, PRODUCED_LIMIT) : produced;
  const links = handoff.links.filter((l) => l.url.startsWith('https:'));
  const outcome = workLozenge(handoff.outcome);

  return (
    <Stack space="space.150" testId="handoff-details">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text weight="medium">{`Outcome: ${OUTCOME_WORDS[handoff.outcome]}`}</Text>
        <Lozenge appearance={outcome.appearance}>{outcome.text}</Lozenge>
      </Inline>
      {handoff.reason && (
        handoff.outcome === 'rejected'
          ? (
            <SectionMessage appearance="warning">
              <Text>{`Refused because: ${handoff.reason}`}</Text>
            </SectionMessage>
          )
          : <Text>{`Refused because: ${handoff.reason}`}</Text>
      )}
      <Stack space="space.050">
        <Text weight="medium">What it received</Text>
        <Text>{handoff.received}</Text>
      </Stack>
      <Stack space="space.050">
        <Text weight="medium">What it produced</Text>
        <Text>{shown}</Text>
        {truncated && (
          <Button appearance="subtle" onClick={() => setShowAll(true)}>
            Show all
          </Button>
        )}
      </Stack>
      {handoff.use && (
        <Stack space="space.050">
          <Text>{`Model: ${handoff.use.model}`}</Text>
          <Text>{`Family: ${handoff.use.family}`}</Text>
          <Text>{`Tokens: ${formatTokens(handoff.use.inputTokens)} in · ${formatTokens(handoff.use.outputTokens)} out`}</Text>
          <Text>{`Cost: ${formatCost(handoff.use.costUsd)}`}</Text>
        </Stack>
      )}
      {links.length > 0 && (
        <Stack space="space.050">
          <Text weight="medium">Links</Text>
          <Stack space="space.050">
            {links.map((l, i) => <LinkButton key={i} label={l.label} url={l.url} />)}
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}

export function TimelineRow({ step, defaultOpen = false }: { step: TimelineStep; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const failedWord = step.kind === 'handoff'
    && (step.handoff.outcome === 'rejected' || step.handoff.outcome === 'error')
    ? OUTCOME_WORDS[step.handoff.outcome]
    : null;
  const outcome = step.kind === 'handoff' ? workLozenge(step.handoff.outcome) : null;

  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Button
            appearance="subtle"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls={panelId}
            testId="timeline-toggle"
          >
            {step.title}
            <span aria-hidden="true">{open ? '−' : '+'}</span>
          </Button>
          {outcome && (
            failedWord
              ? <span data-testid="timeline-outcome"><Lozenge appearance={outcome.appearance}>{outcome.text}</Lozenge></span>
              : <Lozenge appearance={outcome.appearance}>{outcome.text}</Lozenge>
          )}
          {step.kind === 'handoff' && step.handoff.use && (
            <Text color="color.text.subtle">{`Model: ${step.handoff.use.model}`}</Text>
          )}
          {step.at && <Text color="color.text.subtle">{formatDateTime(step.at)}</Text>}
        </Inline>
        <Text>{step.detail}</Text>
        {open && (
          <Box id={panelId} xcss={detailPanel}>
            {step.kind === 'handoff'
              ? <HandoffDetails handoff={step.handoff} />
              : <Text>{step.detail}</Text>}
          </Box>
        )}
      </Stack>
    </Box>
  );
}

export function Timeline({ run }: { run: Run }) {
  const steps = timelineSteps(run);
  const status = runLozenge(run.status);

  return (
    <Stack space="space.300">
      <PageHeader
        breadcrumbs={<WorkBreadcrumbs runNumber={run.number} />}
        testId="work-page-header"
      >
        {`Run #${run.number} — ${run.title}`}
      </PageHeader>
      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Lozenge appearance={status.appearance}>{status.text}</Lozenge>
        <StopReason run={run} />
        {run.recorded && <Text testId="recorded-label">Recorded run</Text>}
      </Inline>
      <section className="run-context" aria-label="Owner, team and goal">
        <RunContextBlock runId={run.id} />
      </section>
      <Stack space="space.150">
        {steps.map((s, i) => <TimelineRow key={i} step={s} />)}
      </Stack>

      <Box xcss={card}>
        <Stack space="space.150">
          <Heading size="small">Links by product</Heading>
          {PRODUCTS.map((p) => {
            const links = groupedLinks(run).filter((l) => l.product === p);
            if (links.length === 0) return null;
            return (
              <Stack key={p} space="space.050">
                <Text weight="medium">{PRODUCT_NAMES[p]}</Text>
                <Stack space="space.050">
                  {links.map((l, i) => <LinkButton key={i} label={l.label} url={l.url} />)}
                </Stack>
              </Stack>
            );
          })}
          {groupedLinks(run).length === 0 && <Text color="color.text.subtle">No links yet.</Text>}
        </Stack>
      </Box>
    </Stack>
  );
}

export function Work({ id }: { id: string | null }) {
  const { run, loading, error } = useRun(id);

  if (id) {
    if (loading) {
      return (
        <Stack space="space.300">
          <PageHeader breadcrumbs={<WorkBreadcrumbs />}>Work</PageHeader>
          <Loading label="Loading run" />
        </Stack>
      );
    }
    if (error) {
      return (
        <Stack space="space.300">
          <PageHeader breadcrumbs={<WorkBreadcrumbs />}>Work</PageHeader>
          <ErrorState message={error} />
        </Stack>
      );
    }
    if (!run) {
      return (
        <Stack space="space.300">
          <PageHeader breadcrumbs={<WorkBreadcrumbs />}>Work</PageHeader>
          <Empty>No such run.</Empty>
        </Stack>
      );
    }
    return <Timeline run={run} />;
  }

  return (
    <Stack space="space.300">
      <PageHeader breadcrumbs={<WorkBreadcrumbs />}>Work</PageHeader>
      <RunList />
    </Stack>
  );
}
