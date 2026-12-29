import type { DemoParsedEvent, DemoPlayerStats } from 'contracts';

/** Valid demo.parsed data, shared by the unit and e2e tests. Every stat has its own value, so a mix-up shows. */
export function demoPlayer(steam64Id: string, overrides: Partial<DemoPlayerStats> = {}): DemoPlayerStats {
  return {
    steam64Id,
    outcome: 'win',
    roundsWon: 1,
    roundsLost: 2,
    kills: 3,
    deaths: 4,
    assists: 5,
    headshotKills: 6,
    totalDamage: 7,
    damagePerRound: 100.55,
    roundsSurvived: 9,
    mvps: 10,
    multi3k: 11,
    multi4k: 12,
    multi5k: 13,
    ctRoundsWon: 14,
    ctRoundsLost: 15,
    tRoundsWon: 16,
    tRoundsLost: 17,
    ctKills: 18,
    tKills: 19,
    openingKills: 20,
    openingDeaths: 21,
    tradeKills: 22,
    kastRounds: 23,
    utilityDamage: 24,
    flashAssists: 25,
    enemiesFlashed: 26,
    clutchesWon: 27,
    ...overrides,
  };
}

export function demoParsed(uploader: string, others: string[] = [], overrides: Partial<DemoParsedEvent> = {}): DemoParsedEvent {
  return {
    eventId: 'evt-demo',
    occurredAt: '2026-12-21T10:10:00.000Z',
    demoId: '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a',
    steam64Id: uploader,
    jobMs: 4200,
    matchKey: 'a'.repeat(64),
    playedAt: '2026-12-20T19:30:00.000Z',
    mapName: 'de_nuke',
    dataSource: 'faceit',
    players: [uploader, ...others].map((id) => demoPlayer(id)),
    ...overrides,
  };
}
