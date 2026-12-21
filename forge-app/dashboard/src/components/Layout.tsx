// App chrome: sidebar navigation, status bar, and the test-data banner.
import type { ReactNode } from 'react';
import { Anchor, Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import { useApp } from '../store.tsx';
import { isTestData } from '../env.ts';
import { Mark } from './Mark.tsx';
import { navigate, useRoute, type Page } from '../routes.ts';
import { formatTime } from '../format.ts';

const NAV: { page: Page; label: string }[] = [
  { page: 'floor', label: 'Floor' },
  { page: 'decisions', label: 'Decisions' },
  { page: 'work', label: 'Work' },
  { page: 'proof', label: 'Proof' },
  { page: 'memory', label: 'Memory' },
  { page: 'costs', label: 'Costs' },
  { page: 'setup', label: 'Setup' },
];

const shell = xcss({
  display: 'grid',
  gridTemplateColumns: '240px minmax(0, 1fr)',
  gridTemplateRows: 'auto 1fr',
  minHeight: '100vh',
  backgroundColor: 'elevation.surface',
  color: 'color.text',
  font: 'font.body',
});

const banner = xcss({
  gridColumn: '1 / -1',
  gridRow: '1',
  paddingBlock: 'space.050',
  paddingInline: 'space.150',
  backgroundColor: 'color.background.warning.subtle',
  borderBottomColor: 'color.border',
  borderBottomWidth: 'border.width',
  borderBottomStyle: 'solid',
  textAlign: 'center',
});

const sidebar = xcss({
  gridColumn: '1',
  gridRow: '2',
  paddingBlock: 'space.300',
  paddingInline: 'space.200',
  borderInlineEndColor: 'color.border',
  borderInlineEndWidth: 'border.width',
  borderInlineEndStyle: 'solid',
  backgroundColor: 'elevation.surface',
});

const brand = xcss({
  display: 'flex',
  alignItems: 'center',
  gap: 'space.100',
});

const navList = xcss({
  display: 'flex',
  flexDirection: 'column',
  gap: 'space.025',
});

const navLink = xcss({
  display: 'flex',
  alignItems: 'center',
  paddingBlock: 'space.100',
  paddingInline: 'space.150',
  borderRadius: 'radius.medium',
  color: 'color.text',
  textDecoration: 'none',
  font: 'font.body',
  ':hover': {
    backgroundColor: 'color.background.neutral.subtle.hovered',
  },
});

const navLinkActive = xcss({
  backgroundColor: 'color.background.selected',
  color: 'color.text.selected',
  fontWeight: 'font.weight.semibold',
  ':hover': {
    backgroundColor: 'color.background.selected.hovered',
  },
});

const main = xcss({
  gridColumn: '2',
  gridRow: '2',
  paddingBlock: 'space.300',
  paddingInline: 'space.400',
  minWidth: '0',
});

const statusbar = xcss({
  minHeight: '20px',
  marginBottom: 'space.150',
});

export function Layout({ children }: { children: ReactNode }) {
  const route = useRoute();
  const { error, lastUpdated, overview } = useApp();

  return (
    <Box xcss={shell}>
      {isTestData && (
        <Box xcss={banner} role="note">
          <Inline space="space.100" alignBlock="center" alignInline="center">
            <Lozenge appearance="moved">Test data</Lozenge>
          </Inline>
        </Box>
      )}
      <Box as="aside" xcss={sidebar}>
        <Stack space="space.200">
          <Button appearance="subtle" onClick={() => navigate('#/floor')}>
            <Box xcss={brand}>
              <Mark size={24} />
              <Text as="span" weight="semibold" size="large">Durga</Text>
            </Box>
          </Button>
          <Box as="nav" aria-label="Pages" xcss={navList}>
            {NAV.map(({ page, label }) => (
              <Anchor
                key={page}
                href={`#/${page}`}
                xcss={[navLink, route.page === page && navLinkActive]}
                testId={`nav-${page}`}
                aria-current={route.page === page ? 'page' : undefined}
              >
                {label}
              </Anchor>
            ))}
          </Box>
        </Stack>
      </Box>

      <Box as="main" xcss={main}>
        <Box xcss={statusbar}>
          {error ? (
            <Text as="span" color="color.text.danger" size="small">
              Can't refresh. {lastUpdated ? `Last updated ${formatTime(lastUpdated.toISOString())}` : ''}
            </Text>
          ) : overview ? (
            <Text as="span" color="color.text.subtle" size="small">
              {lastUpdated ? `Updated ${formatTime(lastUpdated.toISOString())}` : ''}
            </Text>
          ) : null}
        </Box>
        {children}
      </Box>
    </Box>
  );
}
