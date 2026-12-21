// Memory: decisions and lessons, filterable, with a "why did we ship this" chain.
import { useEffect, useState } from 'react';
import type { MemoryEntry, WhyStep } from '../../../../contracts/api.ts';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import PageHeader from '@atlaskit/page-header';
import Breadcrumbs, { BreadcrumbsItem } from '@atlaskit/breadcrumbs';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import EmptyState from '@atlaskit/empty-state';
import Spinner from '@atlaskit/spinner';
import { call } from '../api.ts';
import { useApp } from '../store.tsx';
import { formatDateTime } from '../format.ts';
import { LinkButton } from './common.tsx';

type Kind = 'all' | 'decision' | 'lesson';

const KIND_APPEARANCE = { decision: 'success', lesson: 'default' } as const;

const page = xcss({ maxWidth: '1080px' });
const card = xcss({
  padding: 'space.200',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.large',
  backgroundColor: 'elevation.surface.raised',
});
const field = xcss({
  display: 'flex',
  flexDirection: 'column',
  gap: 'space.050',
});
const control = xcss({
  minHeight: 'size.500',
  minWidth: 'size.1000',
  paddingBlock: 'space.050',
  paddingInline: 'space.100',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.small',
  backgroundColor: 'elevation.surface',
  color: 'color.text',
  font: 'font.body',
});
const listReset = xcss({
  listStyle: 'none',
  margin: '0',
  padding: '0',
});
const whyRow = xcss({
  paddingBlock: 'space.100',
  borderBottomColor: 'color.border',
  borderBottomWidth: 'border.width',
  borderBottomStyle: 'solid',
});

function MemoryHeader() {
  return (
    <PageHeader
      breadcrumbs={
        <Breadcrumbs>
          <BreadcrumbsItem href="#/floor" text="Durga" />
          <BreadcrumbsItem href="#/memory" text="Memory" />
        </Breadcrumbs>
      }
    >
      Memory
    </PageHeader>
  );
}

export function Memory() {
  const { overview } = useApp();
  const [entries, setEntries] = useState<MemoryEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('all');
  const [query, setQuery] = useState('');

  const [runId, setRunId] = useState<string>('');
  const [why, setWhy] = useState<WhyStep[] | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const reply = await call('getMemory', {});
      if (!live) return;
      if (reply.ok) { setEntries(reply.data); setError(null); }
      else setError(reply.error.message);
      setLoading(false);
    })();
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!runId) { setWhy(null); return; }
    let live = true;
    void (async () => {
      const reply = await call('getWhy', { runId });
      if (!live) return;
      setWhy(reply.ok ? reply.data : null);
    })();
    return () => { live = false; };
  }, [runId]);

  const recent = overview?.recent ?? [];

  const filtered = (entries ?? []).filter((e) => {
    if (kind !== 'all' && e.kind !== kind) return false;
    if (query && !`${e.title} ${e.body}`.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  return (
    <Box xcss={page}>
      <Stack space="space.300">
        <MemoryHeader />

        <Inline space="space.200" shouldWrap>
          <Box as="label" xcss={field}>
            <Text as="span" color="color.text.subtle">Kind</Text>
            <Box as="select" xcss={control} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              <option value="all">All</option>
              <option value="decision">Decisions</option>
              <option value="lesson">Lessons</option>
            </Box>
          </Box>
          <Box as="label" xcss={field}>
            <Text as="span" color="color.text.subtle">Search</Text>
            <Box
              as="input"
              xcss={control}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search memory"
            />
          </Box>
        </Inline>

        {loading ? (
          <Inline space="space.100" alignBlock="center" role="status" aria-live="polite">
            <Spinner size="small" label="Loading memory" />
            <Text color="color.text.subtle">Loading memory…</Text>
          </Inline>
        ) : error ? (
          <Box role="alert" testId="error-state">
            <SectionMessage appearance="error" title="Something went wrong.">
              {error}
            </SectionMessage>
          </Box>
        ) : filtered.length === 0 ? (
          <EmptyState header="No entries match." testId="empty-state" />
        ) : (
          <Stack as="ul" space="space.150" xcss={listReset}>
            {filtered.map((e) => (
              <Box as="li" key={e.id} xcss={card}>
                <Stack space="space.100">
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Lozenge appearance={KIND_APPEARANCE[e.kind]}>
                      {e.kind[0]?.toUpperCase()}{e.kind.slice(1)}
                    </Lozenge>
                    <Text weight="semibold">{e.title}</Text>
                  </Inline>
                  <Text as="p">{e.body}</Text>
                  <Text color="color.text.subtle">{e.department} · {formatDateTime(e.at)}</Text>
                  {e.links.length > 0 && (
                    <Inline space="space.100" shouldWrap>
                      {e.links.map((l, i) => <LinkButton key={i} label={l.label} url={l.url} />)}
                    </Inline>
                  )}
                </Stack>
              </Box>
            ))}
          </Stack>
        )}

        <Box as="section">
          <Stack space="space.100">
            <Heading size="small" as="h2">Why did we ship this?</Heading>
            <Box as="label" xcss={field}>
              <Text as="span" color="color.text.subtle">Run</Text>
              <Box as="select" xcss={control} value={runId} onChange={(e) => setRunId(e.target.value)}>
                <option value="">Choose a run</option>
                {recent.map((r) => <option key={r.id} value={r.id}>#{r.number} — {r.title}</option>)}
              </Box>
            </Box>
            {why && (
              <Stack as="ol" space="space.050" xcss={listReset}>
                {why.map((s, i) => (
                  <Box as="li" key={i} xcss={whyRow}>
                    <Stack space="space.050">
                      <Text weight="semibold">{s.label}</Text>
                      <Text color="color.text.subtle">{s.detail}</Text>
                      <Text color="color.text.subtle">{formatDateTime(s.at)}</Text>
                      {s.link && <LinkButton label={s.link.label} url={s.link.url} />}
                    </Stack>
                  </Box>
                ))}
              </Stack>
            )}
          </Stack>
        </Box>
      </Stack>
    </Box>
  );
}
