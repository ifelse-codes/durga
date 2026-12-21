// Small shared atoms: loading, empty, error, commit, links, buttons.
import type { ReactNode } from 'react';
import type { Run } from '../../../../contracts/types.ts';
import { Box, Inline, Text, xcss } from '@atlaskit/primitives';
import Button from '@atlaskit/button/new';
import SectionMessage from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import { openLink } from '../links.ts';
import { shortCommit } from '../derived.ts';
import { stopReason } from '../stage.ts';

const commitStyle = xcss({
  backgroundColor: 'color.background.neutral',
  borderRadius: 'radius.small',
  paddingInline: 'space.050',
  font: 'font.code',
  color: 'color.text',
});

const stateStyle = xcss({
  paddingBlock: 'space.200',
});

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <Box role="status" aria-live="polite">
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" label={label} />
        <Text as="span" color="color.text.subtle">{label}…</Text>
      </Inline>
    </Box>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <Box xcss={stateStyle} testId="empty-state">
      <Text as="span" color="color.text.subtle">{children}</Text>
    </Box>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <Box testId="error-state" role="alert">
      <SectionMessage appearance="error">
        <strong>Something went wrong.</strong> <Text as="span">{message}</Text>
      </SectionMessage>
    </Box>
  );
}

export function Commit({ hash }: { hash: string | null | undefined }) {
  if (!hash) return <Text as="span" color="color.text.subtle">Not yet</Text>;
  return (
    <Box as="code" xcss={commitStyle} title={hash}>{shortCommit(hash)}</Box>
  );
}

export function LinkButton({ label, url }: { label: string; url: string | null | undefined }) {
  const safe = url && url.startsWith('https:');
  const host = safe && url ? new URL(url).host : null;
  return (
    <Button
      appearance="subtle"
      isDisabled={!safe}
      onClick={() => openLink(url)}
    >
      {label}
      {host && <Text as="span" color="color.text.subtle" size="small"> {host}</Text>}
    </Button>
  );
}

/** The reason a run stopped, in one plain-text line, or nothing. */
export function StopReason({ run }: { run: Pick<Run, 'status' | 'blockedReason'> }) {
  const reason = stopReason(run);
  if (!reason) return null;
  return (
    <SectionMessage appearance="warning" testId="stop-reason">
      {`Why it stopped: ${reason}`}
    </SectionMessage>
  );
}
