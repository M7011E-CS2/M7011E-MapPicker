import type { LeetifyMatch, LeetifyTeammate } from './leetify.types.js';
import { toImportedMatch, toPlayerRanks, toSkillRatings, toTeammates } from './leetify.mapper.js';

const STEAM_ID = '76561198034202275';

/** Shape of an element of GET /v3/profile/matches (only the requested player's stats). */
function leetifyMatch(ownScore: number, otherScore: number, overrides: Partial<LeetifyMatch> = {}): LeetifyMatch {
  return {
    id: 'match-1',
    finished_at: '2026-12-01T20:15:00.000Z',
    data_source: 'matchmaking',
    map_name: 'de_inferno',
    has_banned_player: false,
    team_scores: [
      { team_number: 2, score: ownScore },
      { team_number: 3, score: otherScore },
    ],
    stats: [
      {
        steam64_id: STEAM_ID,
        name: 's1mple',
        initial_team_number: 2,
        rounds_won: ownScore,
        rounds_lost: otherScore,
        total_kills: 24,
        total_deaths: 15,
        leetify_rating: 0.0712,
        total_assists: 6,
        total_hs_kills: 11,
        total_damage: 2410,
        dpr: 120.5,
        rounds_survived: 9,
        mvps: 4,
        multi3k: 2,
        multi4k: 1,
        multi5k: 0,
        ct_leetify_rating: 0.081,
        t_leetify_rating: 0.062,
      },
    ],
    ...overrides,
  };
}

describe('toPlayerRanks', () => {
  it('maps snake_case to camelCase without changing values', () => {
    expect(toPlayerRanks({ leetify: 2.68, premier: 26235, faceit: 10, faceit_elo: 3555 })).toEqual({
      premier: 26235,
      faceit: 10,
      faceitElo: 3555,
      leetify: 2.68,
      wingman: null, renown: null, competitive: [],
    });
  });

  it('maps wingman, renown and the per-map competitive ranks', () => {
    expect(
      toPlayerRanks({
        leetify: 2.68,
        premier: 26235,
        faceit: 10,
        faceit_elo: 3555,
        wingman: 18,
        renown: 12000,
        competitive: [
          { map_name: 'de_inferno', rank: 17 },
          { map_name: 'de_nuke', rank: 15 },
        ],
      }),
    ).toMatchObject({
      wingman: 18,
      renown: 12000,
      competitive: [
        { mapName: 'de_inferno', rank: 17 },
        { mapName: 'de_nuke', rank: 15 },
      ],
    });
  });
});

describe('toSkillRatings', () => {
  it('maps every rating as-is', () => {
    expect(
      toSkillRatings({ aim: 92.1, positioning: 61.4, utility: 55.2, clutch: 0.14, opening: 0.03, ct_leetify: 0.05, t_leetify: 0.02 }),
    ).toEqual({ aim: 92.1, positioning: 61.4, utility: 55.2, clutch: 0.14, opening: 0.03, ctLeetify: 0.05, tLeetify: 0.02 });
  });

  it('returns null when Leetify sent no ratings', () => {
    expect(toSkillRatings(undefined)).toBeNull();
  });

  it('turns a single missing rating into null', () => {
    expect(toSkillRatings({ aim: 80 })).toMatchObject({ aim: 80, clutch: null, tLeetify: null });
  });
});

describe('toTeammates', () => {
  const valid = { steam64_id: '76561198000000001', recent_matches_count: 11 };

  it('maps the ID and the count as-is', () => {
    expect(toTeammates([valid, { steam64_id: '76561198000000002', recent_matches_count: 1 }])).toEqual([
      { steam64Id: '76561198000000001', matches: 11 },
      { steam64Id: '76561198000000002', matches: 1 },
    ]);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['empty', []],
  ])('returns [] when the list is %s', (_, teammates) => {
    expect(toTeammates(teammates)).toEqual([]);
  });

  it.each([
    ['ID too short', { ...valid, steam64_id: '123' }],
    ['ID not digits', { ...valid, steam64_id: '7656119800000000x' }],
    ['ID missing', { recent_matches_count: 5 }],
    ['count 0', { ...valid, recent_matches_count: 0 }],
    ['count negative', { ...valid, recent_matches_count: -1 }],
    ['count not whole', { ...valid, recent_matches_count: 2.5 }],
    ['count a string', { ...valid, recent_matches_count: '5' }],
    ['count missing', { steam64_id: valid.steam64_id }],
  ])('skips only the bad entry (%s)', (_, bad) => {
    expect(toTeammates([bad as unknown as LeetifyTeammate, valid])).toEqual([
      { steam64Id: '76561198000000001', matches: 11 },
    ]);
  });
});

describe('toImportedMatch', () => {
  it('maps a won match and copies Leetify values as-is', () => {
    expect(toImportedMatch(leetifyMatch(13, 7), STEAM_ID)).toEqual({
      matchId: 'match-1',
      finishedAt: '2026-12-01T20:15:00.000Z',
      mapName: 'de_inferno',
      dataSource: 'matchmaking',
      outcome: 'win',
      roundsWon: 13,
      roundsLost: 7,
      kills: 24,
      deaths: 15,
      leetifyRating: 0.0712,
      assists: 6,
      headshotKills: 11,
      totalDamage: 2410,
      damagePerRound: 120.5,
      roundsSurvived: 9,
      mvps: 4,
      multi3k: 2,
      multi4k: 1,
      multi5k: 0,
      ctLeetifyRating: 0.081,
      tLeetifyRating: 0.062,
    });
  });

  it('loss when the player team scored less', () => {
    expect(toImportedMatch(leetifyMatch(9, 13), STEAM_ID)?.outcome).toBe('loss');
  });

  it('tie when both teams scored the same', () => {
    expect(toImportedMatch(leetifyMatch(12, 12), STEAM_ID)?.outcome).toBe('tie');
  });

  it('uses the player team, not the first team in the list', () => {
    const match = leetifyMatch(13, 7);
    match.stats[0].initial_team_number = 3; // the player was on the team that scored 7
    expect(toImportedMatch(match, STEAM_ID)?.outcome).toBe('loss');
  });

  it('returns null when the player has no stats entry in the match', () => {
    expect(toImportedMatch(leetifyMatch(13, 7), '76561198000000000')).toBeNull();
  });

  it('returns null when a team score is missing', () => {
    expect(toImportedMatch(leetifyMatch(13, 7, { team_scores: [{ team_number: 2, score: 13 }] }), STEAM_ID)).toBeNull();
  });
});
