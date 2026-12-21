// Costs: per-run AI spend and build minutes, plus today's limits.
import { useEffect, useState } from 'react';
import type { CostRow, Limits } from '../../../../contracts/api.ts';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import PageHeader from '@atlaskit/page-header';
import Breadcrumbs, { BreadcrumbsItem } from '@atlaskit/breadcrumbs';
import Heading from '@atlaskit/heading';
import Badge from '@atlaskit/badge';
import DynamicTable from '@atlaskit/dynamic-table';
import SectionMessage from '@atlaskit/section-message';
import EmptyState from '@atlaskit/empty-state';
import Spinner from '@atlaskit/spinner';
import { call } from '../api.ts';
import { formatDateTime, formatMoney, formatTokens } from '../format.ts';

const page = xcss({ maxWidth: '1080px' });
const card = xcss({
  padding: 'space.200',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.large',
  backgroundColor: 'elevation.surface.raised',
  maxWidth: '560px',
});

function CostsHeader() {
  return (
    <PageHeader
      breadcrumbs={
        <Breadcrumbs>
          <BreadcrumbsItem href="#/floor" text="Durga" />
          <BreadcrumbsItem href="#/costs" text="Costs" />
        </Breadcrumbs>
      }
    >
      Costs
    </PageHeader>
  );
}

function LimitMeters({ limits }: { limits: Limits }) {
  const rows = [
    { label: 'Runs today', value: limits.runsToday, cap: limits.runsPerDay, unit: '' },
    { label: 'AI spend today', value: limits.aiUsdToday, cap: limits.aiUsdPerDay, unit: '$' },
    { label: 'Cards today', value: limits.cardsToday, cap: limits.cardsPerDay, unit: '' },
  ];
  return (
    <Box as="section" xcss={card}>
      <Stack space="space.150">
        <Heading size="small" as="h2">Today's limits</Heading>
        <Stack space="space.100">
          {rows.map((r) => {
            const capped = r.value >= r.cap;
            const value = r.unit === '$' ? formatMoney(r.value) : String(r.value);
            const cap = r.unit === '$' ? formatMoney(r.cap) : String(r.cap);
            return (
              <Inline key={r.label} spread="space-between" alignBlock="center" space="space.100">
                <Text>{r.label}</Text>
                <Inline space="space.050" alignBlock="center">
                  <Badge appearance={capped ? 'danger' : 'neutral'}>{value}</Badge>
                  <Text color="color.text.subtle">/ {cap}</Text>
                </Inline>
              </Inline>
            );
          })}
        </Stack>
      </Stack>
    </Box>
  );
}

export function Costs() {
  const [rows, setRows] = useState<CostRow[] | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const reply = await call('getCosts', {});
      if (!live) return;
      if (reply.ok) { setRows(reply.data.rows); setLimits(reply.data.limits); setError(null); }
      else setError(reply.error.message);
      setLoading(false);
    })();
    return () => { live = false; };
  }, []);

  if (loading) {
    return (
      <Box xcss={page}>
        <Stack space="space.200">
          <CostsHeader />
          <Inline space="space.100" alignBlock="center" role="status" aria-live="polite">
            <Spinner size="small" label="Loading costs" />
            <Text color="color.text.subtle">Loading costs…</Text>
          </Inline>
        </Stack>
      </Box>
    );
  }
  if (error) {
    return (
      <Box xcss={page}>
        <Stack space="space.200">
          <CostsHeader />
          <Box role="alert" testId="error-state">
            <SectionMessage appearance="error" title="Something went wrong.">
              {error}
            </SectionMessage>
          </Box>
        </Stack>
      </Box>
    );
  }
  if (!rows || !limits) {
    return (
      <Box xcss={page}>
        <Stack space="space.200">
          <CostsHeader />
          <EmptyState header="No cost data yet." testId="empty-state" />
        </Stack>
      </Box>
    );
  }

  const head = {
    cells: [
      { key: 'run', content: 'Run' },
      { key: 'ai', content: 'AI spend' },
      { key: 'build', content: 'Build minutes' },
      { key: 'tokens', content: 'Tokens in/out' },
      { key: 'date', content: 'Date' },
    ],
  };
  const tableRows = rows.map((r) => ({
    key: r.runId,
    cells: [
      { key: 'run', content: <Text weight="medium">#{r.number} — {r.title}</Text> },
      { key: 'ai', content: formatMoney(r.aiUsd) },
      { key: 'build', content: `${r.buildMinutes.toFixed(1)} min` },
      { key: 'tokens', content: `${formatTokens(r.inputTokens)} in · ${formatTokens(r.outputTokens)} out` },
      { key: 'date', content: formatDateTime(r.at) },
    ],
  }));

  return (
    <Box xcss={page}>
      <Stack space="space.200">
        <CostsHeader />
        {limits.runsToday >= limits.runsPerDay && (
          <SectionMessage appearance="warning" testId="limit-note">Daily cap reached.</SectionMessage>
        )}

        {rows.length === 0 ? (
          <EmptyState header="No runs have costs yet." testId="empty-state" />
        ) : (
          <DynamicTable
            head={head}
            rows={tableRows}
            rowsPerPage={Math.max(tableRows.length, 1)}
            label="Costs by run"
            testId="costs-table"
          />
        )}

        <LimitMeters limits={limits} />
      </Stack>
    </Box>
  );
}
