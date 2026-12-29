import type { DemoPlayerStats } from 'contracts';
import { demoParsed, demoPlayer } from '../../test/demo-parsed.fixture.js';
import { isDemoParsed, isPlayerLinked, isPlayerUnlinked } from './event-validation.js';

const ALICE = '76561198000000001';
const BOB = '76561198000000002';
const id = (n: number) => `765611980000000${String(n).padStart(2, '0')}`;
const event = demoParsed(ALICE, [BOB]);

describe('isDemoParsed', () => {
  it('accepts 1 to 10 players', () => {
    expect(isDemoParsed(demoParsed(ALICE))).toBe(true);
    expect(isDemoParsed(demoParsed(id(1), Array.from({ length: 9 }, (_, i) => id(i + 2))))).toBe(true);
  });

  it.each([
    ['null', null],
    ['not an object', 'hello'],
    ['demoId not a UUID', { ...event, demoId: 'abc' }],
    ['uploader not a Steam64 ID', { ...event, steam64Id: '123' }],
    ['matchKey too short', { ...event, matchKey: 'a'.repeat(63) }],
    ['matchKey not hex', { ...event, matchKey: 'g'.repeat(64) }],
    ['playedAt not a date', { ...event, playedAt: 'yesterday' }],
    ['playedAt missing', { ...event, playedAt: undefined }],
    ['mapName empty', { ...event, mapName: '' }],
    ['mapName too long for the column', { ...event, mapName: 'x'.repeat(33) }],
    ['unknown dataSource', { ...event, dataSource: 'esea' }],
    ['players not an array', { ...event, players: {} }],
    ['no players', { ...event, players: [] }],
    ['11 players', demoParsed(id(1), Array.from({ length: 10 }, (_, i) => id(i + 2)))],
    ['the same player twice', { ...event, players: [demoPlayer(ALICE), demoPlayer(ALICE)] }],
    ['the uploader not among the players', { ...event, players: [demoPlayer(BOB)] }],
    ['a player that is null', { ...event, players: [demoPlayer(ALICE), null] }],
    ['a player without a valid Steam64 ID', { ...event, players: [demoPlayer(ALICE), demoPlayer('0')] }],
    ['unknown outcome', { ...event, players: [demoPlayer(ALICE, { outcome: 'draw' as never })] }],
  ])('rejects %s', (_, bad) => {
    expect(isDemoParsed(bad)).toBe(false);
  });

  // Every stat of the contract, taken from the fixture so a new one is tested automatically.
  const stats = Object.keys(demoPlayer(ALICE)).filter((k) => k !== 'steam64Id' && k !== 'outcome') as (keyof DemoPlayerStats)[];
  const withStat = (key: string, value: unknown) => ({ ...event, players: [{ ...demoPlayer(ALICE), [key]: value }] });

  it.each(stats)('%s: must be a number from 0 up to what the column holds', (key) => {
    expect(isDemoParsed(withStat(key, 0))).toBe(true);
    for (const bad of [undefined, null, -1, '5', Number.NaN, Infinity, 3_000_000_000]) {
      expect(isDemoParsed(withStat(key, bad)), String(bad)).toBe(false);
    }
  });

  it('only damagePerRound may have decimals', () => {
    for (const key of stats) expect(isDemoParsed(withStat(key, 1.5)), key).toBe(key === 'damagePerRound');
  });
});

describe('isPlayerLinked / isPlayerUnlinked', () => {
  const link = { eventId: 'e', occurredAt: '2026-12-21T10:00:00.000Z', steam64Id: ALICE };
  it.each([isPlayerLinked, isPlayerUnlinked])('needs a Steam64 ID and occurredAt', (check) => {
    expect(check(link)).toBe(true);
    expect(check({ ...link, steam64Id: '123' })).toBe(false);
    expect(check({ ...link, occurredAt: undefined })).toBe(false);
    expect(check(null)).toBe(false);
  });
});
