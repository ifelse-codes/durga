// One place that turns Durga's states into Jira-style Lozenges, so every screen agrees.
// Appearances are Atlaskit Lozenge's: success, inprogress, new, moved, removed, default.
import type { Handoff, RunStatus } from '../../../contracts/types.ts';

export type Appearance = 'success' | 'inprogress' | 'new' | 'moved' | 'removed' | 'default';
export interface LozengeSpec { appearance: Appearance; text: string }

const RUN: Record<RunStatus, LozengeSpec> = {
  running: { appearance: 'inprogress', text: 'In progress' },
  waiting: { appearance: 'new', text: 'Waiting for you' },
  blocked: { appearance: 'moved', text: 'Blocked' },
  done: { appearance: 'success', text: 'Done' },
  stopped: { appearance: 'default', text: 'Stopped' },
  failed: { appearance: 'removed', text: 'Failed' },
  undone: { appearance: 'removed', text: 'Undone' },
};
const WORK: Record<Handoff['outcome'], LozengeSpec> = {
  working: { appearance: 'inprogress', text: 'Working' },
  accepted: { appearance: 'success', text: 'Accepted' },
  rejected: { appearance: 'removed', text: 'Sent back' },
  error: { appearance: 'moved', text: 'Error' },
};
const VERDICT: Record<'passed' | 'failed' | 'not_proven', LozengeSpec> = {
  passed: { appearance: 'success', text: 'Passed' },
  failed: { appearance: 'removed', text: 'Failed' },
  not_proven: { appearance: 'moved', text: 'Not proven' },
};

export const runLozenge = (s: RunStatus): LozengeSpec => RUN[s] ?? { appearance: 'default', text: s };
export const workLozenge = (o: Handoff['outcome']): LozengeSpec => WORK[o] ?? { appearance: 'default', text: o };
export const verdictLozenge = (v: keyof typeof VERDICT): LozengeSpec => VERDICT[v] ?? { appearance: 'default', text: String(v) };
