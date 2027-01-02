import { toPair } from './pair.js';

const SMALL = '0a000000-0000-4000-8000-000000000001';
const LARGE = 'f0000000-0000-4000-8000-000000000002';

describe('toPair', () => {
  it('gives the same pair whoever comes first', () => {
    expect(toPair(SMALL, LARGE)).toEqual({ userA: SMALL, userB: LARGE });
    expect(toPair(LARGE, SMALL)).toEqual({ userA: SMALL, userB: LARGE });
  });

  it('ignores capitals, which would otherwise change the order ("F" comes before "a")', () => {
    expect(toPair(LARGE.toUpperCase(), SMALL.toUpperCase())).toEqual({ userA: SMALL, userB: LARGE });
  });
});
