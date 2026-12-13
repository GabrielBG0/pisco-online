import type { Card, Suit } from './types';

export const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
export const RANK_LABELS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/**
 * Builds a fresh ordered 52 card deck (no jokers).
 * @returns New array of 52 cards with ids 0..51.
 */
export function makeDeck(): Card[] {
  const deck: Card[] = [];
  SUITS.forEach((suit, si) => {
    for (let rank = 1; rank <= 13; rank++) deck.push({ id: si * 13 + rank - 1, rank, suit });
  });
  return deck;
}

/**
 * Fisher-Yates shuffle returning a new array.
 * @param cards Cards to shuffle (not mutated).
 * @param rng Function returning floats in [0, 1).
 * @returns Shuffled copy.
 */
export function shuffle<T>(cards: readonly T[], rng: () => number): T[] {
  const a = cards.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Points of one card. Ace 1, 8 is 0, J/Q/K are 10, everything else is face value.
 * @param card The card.
 * @returns Points, lower is better.
 */
export function cardPoints(card: Card): number {
  if (card.rank === 8) return 0;
  if (card.rank >= 11) return 10;
  return card.rank;
}

/**
 * Total points of a hand. Empty hand is 0.
 * @param cards Cards in the hand (nulls from empty slots are ignored).
 * @returns Sum of points.
 */
export function scoreHand(cards: readonly (Card | null)[]): number {
  let total = 0;
  for (const c of cards) if (c) total += cardPoints(c);
  return total;
}
