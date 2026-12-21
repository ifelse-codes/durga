// The side panel that opens when a room is clicked.
import { useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import type { Department, Link, Run } from '../../../../contracts/types.ts';
import { Box, Grid, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import Heading from '@atlaskit/heading';
import Button from '@atlaskit/button/new';
import { proofLine } from '../derived.ts';
import { LinkButton } from './common.tsx';

function groupedLinks(links: Link[]): Link[] {
  return links.filter((l) => l.url.startsWith('https:'));
}

const backdrop = xcss({
  position: 'fixed',
  inset: 'space.0',
  zIndex: 'modal',
  backgroundColor: 'color.blanket',
  display: 'flex',
  justifyContent: 'flex-end',
});

const panel = xcss({
  width: 'min(420px, 100%)',
  height: '100%',
  overflow: 'auto',
  backgroundColor: 'elevation.surface.overlay',
  boxShadow: 'elevation.shadow.overlay',
  padding: 'space.300',
});

const listReset = xcss({
  margin: 'space.0',
  padding: 'space.0',
  listStyle: 'none',
});

export function RoomPanel({ run, department, onClose }: { run: Run; department: Department; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handoffs = run.handoffs.filter((h) => h.department === department);
  const last = handoffs.at(-1) ?? null;
  const maker = handoffs.filter((h) => h.role === 'maker').at(-1) ?? null;
  const checker = handoffs.filter((h) => h.role === 'checker').at(-1) ?? null;
  const links = groupedLinks([...(last?.links ?? []), ...run.links]);

  return (
    <Box xcss={backdrop} onClick={onClose}>
      <Box
        xcss={panel}
        testId="room-panel"
        role="dialog"
        aria-modal="true"
        aria-label={`${department} room`}
        onClick={(e: ReactMouseEvent) => e.stopPropagation()}
      >
        <Stack space="space.200">
          <Inline space="space.100" alignBlock="center" spread="space-between">
            <Heading size="medium">{department[0]?.toUpperCase()}{department.slice(1)}</Heading>
            <Button appearance="subtle" ref={closeRef} onClick={onClose}>Close</Button>
          </Inline>

          <Grid templateColumns="100px minmax(0, 1fr)" gap="space.100">
            <Text as="span" color="color.text.subtle">Maker</Text>
            <Text as="span">{maker?.use?.model ?? maker?.use?.family ?? 'Not yet'}</Text>
            <Text as="span" color="color.text.subtle">Checker</Text>
            <Text as="span">{checker?.use?.model ?? checker?.use?.family ?? 'Not yet'}</Text>
            <Text as="span" color="color.text.subtle">Came in</Text>
            <Text as="span">{last?.received ?? 'Nothing yet'}</Text>
            <Text as="span" color="color.text.subtle">Went out</Text>
            <Text as="span">{last?.produced ?? 'Nothing yet'}</Text>
            <Text as="span" color="color.text.subtle">The proof</Text>
            <Text as="span">{proofLine(run)}</Text>
          </Grid>

          {links.length > 0 && (
            <Stack space="space.100">
              <Heading size="xsmall">Links</Heading>
              <Box as="ul" xcss={listReset}>
                {links.map((l, i) => (
                  <Box as="li" key={i}><LinkButton label={l.label} url={l.url} /></Box>
                ))}
              </Box>
            </Stack>
          )}
        </Stack>
      </Box>
    </Box>
  );
}
