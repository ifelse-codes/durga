// Status icons: always a shape AND a word, never colour alone.
import type { Verdict as VerdictType } from '../../../../contracts/types.ts';
import CheckCircleIcon from '@atlaskit/icon/core/check-circle';
import CrossCircleIcon from '@atlaskit/icon/core/cross-circle';
import ClockIcon from '@atlaskit/icon/core/clock';
import { Text } from '@atlaskit/primitives';
import { token } from '@atlaskit/tokens';

export function StatusIcon({ verdict }: { verdict: VerdictType }) {
  if (verdict === 'passed') {
    return <CheckCircleIcon label="" color={token('color.icon.success')} />;
  }
  if (verdict === 'failed') {
    return <CrossCircleIcon label="" color={token('color.icon.danger')} />;
  }
  return <ClockIcon label="" color={token('color.icon.subtle')} />;
}

const VERDICT_WORDS: Record<VerdictType, string> = { passed: 'Passed', failed: 'Failed', not_proven: 'Not proven' };

export function Verdict({ verdict }: { verdict: VerdictType }) {
  const word = VERDICT_WORDS[verdict];
  const color = verdict === 'passed' ? 'color.text.success' : verdict === 'failed' ? 'color.text.danger' : 'color.text.subtle';
  return (
    <span className="verdict" data-verdict={verdict} data-testid="verdict">
      <StatusIcon verdict={verdict} />
      <Text as="span" color={color} weight="semibold">{word}</Text>
    </span>
  );
}

export function VerdictWord({ verdict }: { verdict: VerdictType }) {
  return <>{VERDICT_WORDS[verdict]}</>;
}
