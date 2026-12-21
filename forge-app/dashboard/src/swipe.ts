// Swipe decision logic. Pure: no DOM, no events. Tested in swipe.test.ts.

/** A swipe must cross this fraction of the card width. */
export const SWIPE_FRACTION = 0.35;
/** A fast flick (px/s) counts even below the distance threshold. */
export const FLICK_SPEED = 600;

export type SwipeDirection = 'right' | 'left';

export interface SwipeInput {
  /** Signed horizontal travel in pixels (positive = right). */
  dx: number;
  /** The card's width in pixels. */
  width: number;
  /** Horizontal velocity in px/s (positive = right). */
  velocity: number;
}

/**
 * Decide whether a released swipe counts, and which way. Returns null when the
 * drag was too short and too slow, so nothing is sent.
 */
export function swipeDecision(input: SwipeInput): SwipeDirection | null {
  if (input.width <= 0) return null;
  const fraction = Math.abs(input.dx) / input.width;
  const fast = Math.abs(input.velocity) >= FLICK_SPEED;
  if (fraction < SWIPE_FRACTION && !fast) return null;
  return input.dx > 0 ? 'right' : 'left';
}

/** Map a swipe direction to the choice it sends, for a `ship` card. */
export function shipChoice(direction: SwipeDirection): 'ship' | 'hold' {
  return direction === 'right' ? 'ship' : 'hold';
}

/** The answer phases a decision card can be in. */
export type DecisionPhase = 'idle' | 'sending' | 'sent' | 'error';

/** True when a card may still be answered: idle, or after an error it can be tried again. */
export function canAnswer(phase: DecisionPhase): boolean {
  return phase !== 'sending' && phase !== 'sent';
}
