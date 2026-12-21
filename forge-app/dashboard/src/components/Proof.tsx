// Proof: requirement table, overall verdict, attempts, review and security.
import type { CheckResult, Requirement, Verdict } from '../../../../contracts/types.ts';
import Breadcrumbs, { BreadcrumbsItem } from '@atlaskit/breadcrumbs';
import DynamicTable from '@atlaskit/dynamic-table';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import PageHeader from '@atlaskit/page-header';
import SectionMessage from '@atlaskit/section-message';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import { useRun } from '../store.tsx';
import { formatDateTime, formatSeconds } from '../format.ts';
import { Commit, Empty, ErrorState, LinkButton, Loading } from './common.tsx';
import { latestProof, latestReview, latestSecurity } from '../derived.ts';
import { verdictLozenge } from '../lozenge.ts';

const card = xcss({
  padding: 'space.200',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  backgroundColor: 'elevation.surface.raised',
});

function checkFor(checks: CheckResult[], reqId: string): CheckResult | null {
  return checks.find((c) => c.requirementIds.includes(reqId)) ?? null;
}

function ProofBreadcrumbs({ runNumber }: { runNumber?: number }) {
  return (
    <Breadcrumbs>
      <BreadcrumbsItem href="#/floor" text="Durga" />
      {runNumber === undefined
        ? <BreadcrumbsItem text="Proof" />
        : <BreadcrumbsItem href="#/proof" text="Proof" />}
      {runNumber !== undefined && <BreadcrumbsItem text={`Run ${runNumber}`} />}
    </Breadcrumbs>
  );
}

function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const spec = verdictLozenge(verdict);
  return (
    <span data-verdict={verdict} data-testid="verdict">
      <Lozenge appearance={spec.appearance}>{spec.text}</Lozenge>
    </span>
  );
}

function FilmCard({ caption, url, label }: { caption: string; url: string; label: string }) {
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Text weight="medium">{caption}</Text>
        <LinkButton label={label} url={url} />
      </Stack>
    </Box>
  );
}

export function Proof({ id }: { id: string | null }) {
  const { run, loading, error } = useRun(id);

  if (loading) {
    return (
      <Stack space="space.300">
        <PageHeader breadcrumbs={<ProofBreadcrumbs />}>Proof</PageHeader>
        <Loading label="Loading proof" />
      </Stack>
    );
  }
  if (error) {
    return (
      <Stack space="space.300">
        <PageHeader breadcrumbs={<ProofBreadcrumbs />}>Proof</PageHeader>
        <ErrorState message={error} />
      </Stack>
    );
  }
  if (!run) {
    return (
      <Stack space="space.300">
        <PageHeader breadcrumbs={<ProofBreadcrumbs />}>Proof</PageHeader>
        <Empty>No run to prove yet.</Empty>
      </Stack>
    );
  }

  const proof = latestProof(run);
  const review = latestReview(run);
  const security = latestSecurity(run);
  const hasFilms = Boolean(proof?.beforeVideoUrl || proof?.afterVideoUrl);

  const head = {
    cells: [
      { key: 'check', content: 'Check' },
      { key: 'requirement', content: 'Requirement' },
      { key: 'verdict', content: 'Verdict' },
      { key: 'evidence', content: 'Evidence' },
    ],
  };
  const rows = run.requirements.map((r: Requirement) => {
    const check = proof ? checkFor(proof.checks, r.id) : null;
    return {
      key: r.id,
      cells: [
        { key: 'check', content: check ? check.what : 'Not checked' },
        { key: 'requirement', content: `When ${r.when}, then ${r.then}` },
        {
          key: 'verdict',
          content: check
            ? <VerdictBadge verdict={check.verdict} />
            : <Text color="color.text.subtle">Not yet</Text>,
        },
        { key: 'evidence', content: check ? `Check ${check.id}` : 'No evidence yet' },
      ],
    };
  });

  return (
    <Stack space="space.300">
      <PageHeader
        breadcrumbs={<ProofBreadcrumbs runNumber={run.number} />}
        actions={(
          <Inline space="space.100" alignBlock="center" shouldWrap>
            {run.recorded && <Text testId="recorded-label">Recorded run</Text>}
            {proof ? <VerdictBadge verdict={proof.verdict} /> : <Text color="color.text.subtle">Not proven yet</Text>}
          </Inline>
        )}
        testId="proof-page-header"
      >
        Proof
      </PageHeader>

      <Box xcss={card}>
        <Inline space="space.300" shouldWrap>
          <Stack space="space.050">
            <Text size="small" color="color.text.subtle">Run</Text>
            <Text>{`#${run.number} — ${run.title}`}</Text>
          </Stack>
          <Stack space="space.050">
            <Text size="small" color="color.text.subtle">Commit</Text>
            <Text><Commit hash={run.commit} /></Text>
          </Stack>
          <Stack space="space.050">
            <Text size="small" color="color.text.subtle">Praman</Text>
            <Text>{proof?.pramanVersion ?? 'Not yet'}</Text>
          </Stack>
          <Stack space="space.050">
            <Text size="small" color="color.text.subtle">Build time</Text>
            <Text>{proof ? formatSeconds(proof.buildSeconds) : 'Not yet'}</Text>
          </Stack>
        </Inline>
      </Box>

      <Stack space="space.150">
        <Heading size="small">Checks</Heading>
        {run.requirements.length > 0 ? (
          <DynamicTable head={head} rows={rows} label="Proof checks" testId="proof-checks" />
        ) : (
          <Empty>No requirements were written for this run.</Empty>
        )}
      </Stack>

      <Stack space="space.150">
        <Heading size="small">Films</Heading>
        {hasFilms ? (
          <Inline space="space.200" shouldWrap>
            {proof?.beforeVideoUrl && <FilmCard caption="Before" label="Before film" url={proof.beforeVideoUrl} />}
            {proof?.afterVideoUrl && <FilmCard caption="After" label="After film" url={proof.afterVideoUrl} />}
          </Inline>
        ) : (
          <SectionMessage appearance="information">
            <Text>No films for this proof</Text>
          </SectionMessage>
        )}
      </Stack>

      {run.proofs.length > 0 && (
        <Stack space="space.150">
          <Heading size="small">Attempts</Heading>
          <Stack space="space.100">
            {run.proofs.map((p) => (
              <Box key={p.attempt} xcss={card}>
                <Stack space="space.100">
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Text weight="medium">{`Attempt ${p.attempt}`}</Text>
                    <VerdictBadge verdict={p.verdict} />
                    <Text color="color.text.subtle">{formatDateTime(p.provedAt)}</Text>
                    {p.workshopUrl && <LinkButton label="Workshop run" url={p.workshopUrl} />}
                  </Inline>
                  {p.verdict !== 'passed' && (
                    <Stack space="space.050">
                      {p.checks.filter((c) => c.verdict !== 'passed').map((c) => (
                        <Text key={c.id}>{c.what}</Text>
                      ))}
                      {p.checks.every((c) => c.verdict === 'passed') && <Text>The proof did not pass.</Text>}
                    </Stack>
                  )}
                </Stack>
              </Box>
            ))}
          </Stack>
        </Stack>
      )}

      <Stack space="space.150">
        <Heading size="small">Review</Heading>
        {review ? (
          <Box xcss={card}>
            <Stack space="space.100">
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <span data-verdict={review.verdict === 'ACCEPT' ? 'passed' : 'failed'}>
                  <Lozenge appearance={verdictLozenge(review.verdict === 'ACCEPT' ? 'passed' : 'failed').appearance}>
                    {review.verdict === 'ACCEPT' ? 'Accepted' : 'Rejected'}
                  </Lozenge>
                </span>
                <Text color="color.text.subtle">{`by ${review.family}`}</Text>
              </Inline>
              {review.defects.length > 0 && (
                <Stack space="space.050">
                  {review.defects.map((d, i) => <Text key={i}>{d}</Text>)}
                </Stack>
              )}
            </Stack>
          </Box>
        ) : <Text color="color.text.subtle">No review yet.</Text>}
      </Stack>

      <Stack space="space.150">
        <Heading size="small">Security</Heading>
        {security ? (
          <Box xcss={card}>
            <Stack space="space.100">
              <span data-verdict={security.clear ? 'passed' : 'failed'}>
                <Lozenge appearance={verdictLozenge(security.clear ? 'passed' : 'failed').appearance}>
                  {security.clear ? 'Clear' : 'Findings'}
                </Lozenge>
              </span>
              {security.findings.length > 0 && (
                <Stack space="space.050">
                  {security.findings.map((f, i) => (
                    <Text key={i}>{`${f.file}:${f.line} — ${f.note}`}</Text>
                  ))}
                </Stack>
              )}
            </Stack>
          </Box>
        ) : <Text color="color.text.subtle">No scan yet.</Text>}
      </Stack>
    </Stack>
  );
}
