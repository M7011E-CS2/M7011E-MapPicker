import { isMapWinrateUpdated, isPlayerUnlinked } from './player-stats.validation.js';

const STEAM_ID = '76561198034202275';

function winrateEvent(overrides: Record<string, unknown> = {}) {
  return {
    eventId: 'e1',
    occurredAt: '2026-12-14T10:00:00.000Z',
    steam64Id: STEAM_ID,
    maps: [{ mapName: 'de_inferno', matches: 12, wins: 7, losses: 4, ties: 1 }],
    ...overrides,
  };
}

describe('isMapWinrateUpdated', () => {
  it('accepts a valid event', () => {
    expect(isMapWinrateUpdated(winrateEvent())).toBe(true);
  });

  it('accepts a player with no maps yet', () => {
    expect(isMapWinrateUpdated(winrateEvent({ maps: [] }))).toBe(true);
  });

  it.each([
    ['null', null],
    ['a string', 'hello'],
    ['missing eventId', winrateEvent({ eventId: undefined })],
    ['missing occurredAt', winrateEvent({ occurredAt: undefined })],
    ['an occurredAt that is not a date', winrateEvent({ occurredAt: 'yesterday' })],
    ['a bad Steam64 ID', winrateEvent({ steam64Id: '12345' })],
    // 17-digit ids don't fit exactly in a JS number, which is why they must be strings.
    ['a numeric Steam64 ID', winrateEvent({ steam64Id: 7656119803420227 })],
    ['maps not an array', winrateEvent({ maps: {} })],
    ['a map without a name', winrateEvent({ maps: [{ matches: 1, wins: 1, losses: 0, ties: 0 }] })],
    ['a negative count', winrateEvent({ maps: [{ mapName: 'de_nuke', matches: 0, wins: -1, losses: 1, ties: 0 }] })],
    [
      'counts that do not add up',
      winrateEvent({ maps: [{ mapName: 'de_nuke', matches: 5, wins: 1, losses: 1, ties: 0 }] }),
    ],
  ])('rejects %s', (_label, value) => {
    expect(isMapWinrateUpdated(value)).toBe(false);
  });
});

describe('isPlayerUnlinked', () => {
  it('accepts a valid event', () => {
    expect(isPlayerUnlinked({ eventId: 'e2', occurredAt: '2026-12-14T10:00:00.000Z', steam64Id: STEAM_ID })).toBe(true);
  });

  it('rejects a bad Steam64 ID', () => {
    expect(isPlayerUnlinked({ eventId: 'e2', steam64Id: 'abc' })).toBe(false);
  });
});
