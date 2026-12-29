import { createHash } from 'node:crypto';
import { type Side, matchKey } from './match-key.js';

const A = '76561198000000001';
const B = '76561198000000002';
const winners: Side[] = ['T', 'CT', 'CT'];

describe('matchKey', () => {
  const key = matchKey('de_nuke', [A, B], winners);

  it('is the SHA-256 of map, sorted players and round winners', () => {
    expect(key).toBe(createHash('sha256').update(`de_nuke|${A},${B}|T,CT,CT`).digest('hex'));
    expect(key).toMatch(/^[0-9a-f]{64}$/);
  });

  it('does not depend on the order of the players, and leaves the input array alone', () => {
    const players = [B, A];
    expect(matchKey('de_nuke', players, winners)).toBe(key);
    expect(players).toEqual([B, A]);
  });

  it.each<[string, string]>([
    ['one round result', matchKey('de_nuke', [A, B], ['T', 'CT', 'T'])],
    ['the order of the rounds', matchKey('de_nuke', [A, B], ['CT', 'T', 'CT'])],
    ['one more round', matchKey('de_nuke', [A, B], [...winners, 'T'])],
    ['the map', matchKey('de_inferno', [A, B], winners)],
    ['the players', matchKey('de_nuke', [A], winners)],
  ])('changes with %s', (_, other) => {
    expect(other).not.toBe(key);
  });
});
