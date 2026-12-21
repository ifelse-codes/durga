import { describe, expect, it } from 'vitest';
import { swipeDecision, shipChoice, canAnswer, SWIPE_FRACTION, FLICK_SPEED } from './swipe.ts';

describe('swipeDecision', () => {
  it('returns null for a short, slow drag', () => {
    expect(swipeDecision({ dx: 30, width: 320, velocity: 0 })).toBeNull();
    expect(swipeDecision({ dx: 100, width: 320, velocity: 200 })).toBeNull();
  });

  it('accepts a drag past the 35% threshold', () => {
    expect(swipeDecision({ dx: 120, width: 320, velocity: 0 })).toBe('right');
    expect(swipeDecision({ dx: -120, width: 320, velocity: 0 })).toBe('left');
  });

  it('accepts exactly the threshold', () => {
    expect(swipeDecision({ dx: 320 * SWIPE_FRACTION, width: 320, velocity: 0 })).toBe('right');
  });

  it('accepts a fast flick below the threshold', () => {
    expect(swipeDecision({ dx: 40, width: 320, velocity: FLICK_SPEED })).toBe('right');
    expect(swipeDecision({ dx: -40, width: 320, velocity: -FLICK_SPEED })).toBe('left');
  });

  it('refuses a zero or negative width', () => {
    expect(swipeDecision({ dx: 100, width: 0, velocity: 0 })).toBeNull();
    expect(swipeDecision({ dx: 100, width: -5, velocity: 0 })).toBeNull();
  });
});

describe('shipChoice', () => {
  it('maps right to ship and left to hold', () => {
    expect(shipChoice('right')).toBe('ship');
    expect(shipChoice('left')).toBe('hold');
  });
});

describe('canAnswer', () => {
  it('lets a card be tried again after an error', () => {
    expect(canAnswer('idle')).toBe(true);
    expect(canAnswer('error')).toBe(true);
  });

  it('locks the card only while sending and after it is sent', () => {
    expect(canAnswer('sending')).toBe(false);
    expect(canAnswer('sent')).toBe(false);
  });
});
