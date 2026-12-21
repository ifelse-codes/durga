// The swipe deck. One decision per card, answered by drag, keys or buttons.
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { DecisionCard as Card } from '../../../../contracts/types.ts';
import { Box, Inline, Pressable, Stack, Text, xcss } from '@atlaskit/primitives';
import Badge from '@atlaskit/badge';
import PageHeader from '@atlaskit/page-header';
import Breadcrumbs, { BreadcrumbsItem } from '@atlaskit/breadcrumbs';
import Heading from '@atlaskit/heading';
import Button from '@atlaskit/button/new';
import SectionMessage from '@atlaskit/section-message';
import EmptyState from '@atlaskit/empty-state';
import Spinner from '@atlaskit/spinner';
import VideoIcon from '@atlaskit/icon/core/video';
import { waitingCards } from '../derived.ts';
import { useApp } from '../store.tsx';
import { call } from '../api.ts';
import { swipeDecision, shipChoice, canAnswer } from '../swipe.ts';
import { Commit, LinkButton } from './common.tsx';

type Phase = 'idle' | 'sending' | 'sent' | 'error';

const page = xcss({ maxWidth: '1080px' });
const card = xcss({
  position: 'relative',
  maxWidth: '560px',
  padding: 'space.300',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.large',
  backgroundColor: 'elevation.surface.raised',
  boxShadow: 'elevation.shadow.raised',
  touchAction: 'pan-y',
  userSelect: 'none',
  transition: 'transform 300ms ease',
});
const cardDragging = xcss({ transition: 'none' });
const cardError = xcss({ borderColor: 'color.border.danger' });
const videoFrame = xcss({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '120px',
  height: '68px',
  borderRadius: 'radius.small',
  backgroundColor: 'color.background.neutral',
  color: 'color.text.subtle',
});
const choiceRow = xcss({
  display: 'flex',
  width: '100%',
  textAlign: 'left',
  paddingBlock: 'space.150',
  paddingInline: 'space.150',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'radius.medium',
  backgroundColor: 'elevation.surface',
  color: 'color.text',
});
const choiceRowSelected = xcss({
  borderColor: 'color.border.selected',
  backgroundColor: 'color.background.selected',
});
const hintsRow = xcss({
  display: 'flex',
  justifyContent: 'space-between',
});
const ifNone = xcss({
  marginTop: 'space.150',
  paddingTop: 'space.100',
  borderTopColor: 'color.border',
  borderTopWidth: 'border.width',
  borderTopStyle: 'solid',
});

function DecisionsHeader() {
  return (
    <PageHeader
      breadcrumbs={
        <Breadcrumbs>
          <BreadcrumbsItem href="#/floor" text="Durga" />
          <BreadcrumbsItem href="#/decisions" text="Decisions" />
        </Breadcrumbs>
      }
    >
      Decisions
    </PageHeader>
  );
}

function DecisionCardView({ card: decision }: { card: Card }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [message, setMessage] = useState('');
  const [choice, setChoice] = useState<string | null>(null);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const ref = useRef<HTMLElement>(null);
  const widthRef = useRef(320);
  const startX = useRef(0);
  const lastX = useRef(0);
  const lastT = useRef(0);
  const velocity = useRef(0);
  const pointerId = useRef<number | null>(null);

  const send = async (choiceId: string) => {
    if (!canAnswer(phase)) return;
    setPhase('sending');
    setMessage('');
    setDragX(0);
    const reply = await call('answerCard', { cardId: decision.id, choiceId, commit: decision.commit });
    if (reply.ok) {
      setMessage(choiceId === 'ship' ? 'Shipped — going live.' : choiceId === 'hold' ? 'Held.' : 'Recorded.');
      setPhase('sent');
    } else {
      setMessage(reply.error.message);
      setPhase('error');
      setDragX(0);
    }
  };

  const onDown = (e: PointerEvent) => {
    if (decision.kind !== 'ship' || !canAnswer(phase)) return;
    if (pointerId.current !== null) return;
    if ((e.target as HTMLElement).closest('button')) return;
    pointerId.current = e.pointerId;
    widthRef.current = ref.current?.offsetWidth || 320;
    startX.current = e.clientX;
    lastX.current = e.clientX;
    lastT.current = performance.now();
    velocity.current = 0;
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId.current) return;
    const now = performance.now();
    const dx = e.clientX - startX.current;
    const dt = Math.max(1, now - lastT.current);
    velocity.current = ((e.clientX - lastX.current) / dt) * 1000;
    lastX.current = e.clientX;
    lastT.current = now;
    setDragX(dx);
  };
  const onUp = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId.current) return;
    pointerId.current = null;
    setDragging(false);
    const finalDx = e.clientX - startX.current;
    const direction = swipeDecision({ dx: finalDx, width: widthRef.current, velocity: velocity.current });
    if (direction) {
      void send(shipChoice(direction));
    } else {
      setDragX(0);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!canAnswer(phase)) return;
    if (decision.kind === 'ship') {
      if (e.key === 'ArrowRight') { e.preventDefault(); void send('ship'); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); void send('hold'); }
    } else {
      if (e.key >= '1' && e.key <= '9') {
        const n = Number(e.key) - 1;
        const c = decision.choices[n];
        if (c) setChoice(c.id);
      } else if (e.key === 'Enter' && choice) {
        e.preventDefault();
        void send(choice);
      }
    }
  };

  const tilt = widthRef.current ? (dragX / widthRef.current) * 8 : 0;
  const style: CSSProperties | undefined = decision.kind === 'ship'
    ? { transform: `translateX(${dragX}px) rotate(${tilt}deg)` }
    : undefined;
  const kindWord = decision.kind === 'ship' ? 'Ship' : decision.kind === 'choose' ? 'Choose' : 'Question';

  return (
    <Box
      as="article"
      xcss={[card, dragging && cardDragging, phase === 'error' && cardError]}
      testId="decision-card"
      tabIndex={0}
      style={style}
      ref={ref}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => { pointerId.current = null; setDragging(false); setDragX(0); }}
      onKeyDown={onKeyDown}
      aria-label={decision.question}
    >
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text weight="semibold" color="color.text.subtle">{kindWord}</Text>
          {decision.commit && (
            <Text color="color.text.subtle">Approving <Commit hash={decision.commit} /></Text>
          )}
        </Inline>

        <Heading size="medium" as="h2">{decision.question}</Heading>
        {decision.proofLine && <Text as="p" color="color.text.subtle">{decision.proofLine}</Text>}

        {decision.videoUrl && (
          <Inline space="space.150" alignBlock="center" shouldWrap>
            <Box xcss={videoFrame} aria-hidden="true">
              <VideoIcon label="" />
            </Box>
            <LinkButton label="Watch the proof" url={decision.videoUrl} />
          </Inline>
        )}

        {decision.kind === 'ship' ? (
          <Stack space="space.100">
            <Box xcss={hintsRow} aria-hidden="true">
              <Text color="color.text.subtle">← Hold</Text>
              <Text color="color.text.subtle">Ship →</Text>
            </Box>
            <Inline space="space.100">
              <Button
                appearance="default"
                testId="answer-hold"
                isDisabled={!canAnswer(phase)}
                onClick={() => void send('hold')}
              >
                Hold
              </Button>
              <Button
                appearance="primary"
                testId="answer-ship"
                isDisabled={!canAnswer(phase)}
                onClick={() => void send('ship')}
              >
                Ship
              </Button>
            </Inline>
            <Text color="color.text.subtle">Swipe right to ship, left holds.</Text>
          </Stack>
        ) : (
          <Stack space="space.100">
            {decision.choices.map((c, i) => {
              const selected = choice === c.id;
              return (
                <Pressable
                  key={c.id}
                  type="button"
                  aria-pressed={selected}
                  isDisabled={!canAnswer(phase)}
                  testId={`choice-${c.id}`}
                  onClick={() => setChoice(c.id)}
                  xcss={[choiceRow, selected && choiceRowSelected]}
                >
                  <Inline as="span" space="space.100" alignBlock="center" grow="fill">
                    <Badge appearance={selected ? 'information' : 'neutral'}>{i + 1}</Badge>
                    <Stack as="span" space="space.050" grow="fill">
                      <Text weight="medium">{c.label}</Text>
                      <Text color="color.text.subtle">{c.detail}</Text>
                    </Stack>
                  </Inline>
                </Pressable>
              );
            })}
            <Inline>
              <Button
                appearance="primary"
                testId="confirm-choice"
                isDisabled={!canAnswer(phase) || !choice}
                onClick={() => choice && void send(choice)}
              >
                Confirm
              </Button>
            </Inline>
          </Stack>
        )}

        <Box xcss={ifNone}>
          <Text as="p" color="color.text.subtle">If nobody answers: {decision.ifNoAnswer}</Text>
        </Box>
      </Stack>

      {phase === 'sending' && (
        <Box role="status" aria-live="polite">
          <Text weight="medium" color="color.text.subtle">Sending</Text>
        </Box>
      )}
      {phase === 'sent' && (
        <Box role="status" aria-live="polite">
          <Text weight="medium" color="color.text.success">{message}</Text>
        </Box>
      )}
      {phase === 'error' && (
        <Box role="alert">
          <SectionMessage appearance="error">{message}</SectionMessage>
        </Box>
      )}
    </Box>
  );
}

export function Decisions() {
  const { overview, loading, error } = useApp();
  const run = overview?.current ?? null;
  const cards = waitingCards(run);

  if (loading) {
    return (
      <Box xcss={page}>
        <Stack space="space.200">
          <DecisionsHeader />
          <Inline space="space.100" alignBlock="center" role="status" aria-live="polite">
            <Spinner size="small" label="Loading decisions" />
            <Text color="color.text.subtle">Loading decisions…</Text>
          </Inline>
        </Stack>
      </Box>
    );
  }
  if (error && !run) {
    return (
      <Box xcss={page}>
        <Stack space="space.200">
          <DecisionsHeader />
          <Box role="alert" testId="error-state">
            <SectionMessage appearance="error" title="Something went wrong.">
              {error}
            </SectionMessage>
          </Box>
        </Stack>
      </Box>
    );
  }

  if (cards.length === 0) {
    return (
      <Box xcss={page}>
        <Stack space="space.200">
          <DecisionsHeader />
          <EmptyState header="Nothing needs you right now" testId="empty-state" />
        </Stack>
      </Box>
    );
  }

  return (
    <Box xcss={page}>
      <Stack space="space.200">
        <DecisionsHeader />
        <Text color="color.text.subtle">
          {cards.length} question{cards.length === 1 ? '' : 's'} waiting.
        </Text>
        <Stack space="space.300">
          {cards.map((c) => <DecisionCardView key={c.id} card={c} />)}
        </Stack>
      </Stack>
    </Box>
  );
}
