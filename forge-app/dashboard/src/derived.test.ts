import { describe, expect, it } from 'vitest';
import { waitingCards } from './derived.ts';

const card = (id: string, answered: boolean) => ({ id, answer: answered ? { choiceId: 'x', accountId: 'a', at: 't' } : null }) as any;

describe('waitingCards', () => {
  it('shows only the newest card, and only while it is unanswered', () => {
    // A ship card left open by Break it sits before the newer question: it is closed, not shown.
    expect(waitingCards({ cards: [card('ship-old', false), card('ask', false)] }).map((c) => c.id)).toEqual(['ask']);
    expect(waitingCards({ cards: [card('choose', true), card('ship', false)] }).map((c) => c.id)).toEqual(['ship']);
    expect(waitingCards({ cards: [card('ship', true)] })).toEqual([]);
    expect(waitingCards({ cards: [] })).toEqual([]);
    expect(waitingCards(null)).toEqual([]);
  });
});
