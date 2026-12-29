import {
  type BlindEvent,
  type CounterRow,
  type DeathEvent,
  type DemoEvents,
  type HurtEvent,
  type ParsedDemo,
  type RoundEndEvent,
  dataSourceOf,
  findRounds,
  playerStats,
  playersInDemo,
  selectPlayers,
} from './demo-stats.js';

/** Three players per side. ME plays T unless a test says otherwise. */
const id = (n: number) => `7656119800000000${n}`;
const [ME, T2, T3, CT1, CT2, CT3] = [1, 2, 3, 4, 5, 6].map(id);
const START: Record<string, number> = { [ME]: 2, [T2]: 2, [T3]: 2, [CT1]: 3, [CT2]: 3, [CT3]: 3 };

/** Round r (0, 1, …) goes live at r*10000+1000 and ends at r*10000+9000. */
const live = (r: number) => r * 10_000 + 1000;
const end = (r: number) => r * 10_000 + 9000;
const seconds = (n: number) => n * 64;

const roundEnd = (r: number, winner: RoundEndEvent['winner'], extra: Partial<RoundEndEvent> = {}): RoundEndEvent => ({
  tick: end(r),
  winner,
  total_rounds_played: r + 1,
  is_warmup_period: false,
  ...extra,
});

const death = (tick: number, attacker: string | null, victim: string, extra: Partial<DeathEvent> = {}): DeathEvent => ({
  tick,
  attacker_steamid: attacker,
  attacker_team_num: attacker ? START[attacker] : null,
  user_steamid: victim,
  user_team_num: START[victim],
  assister_steamid: null,
  assister_team_num: null,
  assistedflash: false,
  headshot: false,
  ...extra,
});

const hurt = (tick: number, attacker: string, victim: string, dmg: number, health: number, weapon = 'ak47'): HurtEvent => ({
  tick,
  attacker_steamid: attacker,
  attacker_team_num: START[attacker],
  user_steamid: victim,
  user_team_num: START[victim],
  dmg_health: dmg,
  health,
  weapon,
});

const noEvents = (): DemoEvents => ({ matchStarts: [], roundEnds: [], freezeEnds: [], deaths: [], hurts: [], blinds: [], mvps: [] });

/** A demo with these round winners. Who is alive at a round's end follows from the deaths. */
function demo(winners: RoundEndEvent['winner'][], events: Partial<DemoEvents> = {}, extra: Partial<ParsedDemo> = {}): ParsedDemo {
  const all: DemoEvents = {
    ...noEvents(),
    roundEnds: winners.map((w, r) => roundEnd(r, w)),
    freezeEnds: winners.map((_, r) => ({ tick: live(r) })),
    ...events,
  };
  const teams = winners.flatMap((_, r) =>
    Object.entries(START).map(([steamid, team_num]) => ({
      tick: end(r),
      steamid,
      team_num,
      is_alive: !all.deaths.some((d) => d.user_steamid === steamid && d.tick >= live(r) && d.tick <= end(r)),
    })),
  );
  return { rounds: findRounds(all), events: all, teams, counters: [], ...extra };
}

describe('findRounds', () => {
  const rounds = (events: Partial<DemoEvents>) => findRounds({ ...noEvents(), ...events });

  it('no finished round → [] (the reader reports INCOMPLETE)', () => {
    expect(rounds({})).toEqual([]);
    expect(rounds({ roundEnds: [roundEnd(0, null)] })).toEqual([]);
  });

  it('accepts the winner as 2/3 and as "T"/"CT"', () => {
    const all = rounds({ roundEnds: [2, 3, 'T', 'CT'].map((w, r) => roundEnd(r, w)) });
    expect(all.map((r) => r.winner)).toEqual(['T', 'CT', 'T', 'CT']);
  });

  it('leaves out warmup rounds', () => {
    const all = rounds({ roundEnds: [roundEnd(0, 'T', { is_warmup_period: true, total_rounds_played: 0 }), roundEnd(1, 'CT')] });
    expect(all.map((r) => r.winner)).toEqual(['CT']);
  });

  it('a demo that marks every round as warmup is still used', () => {
    const all = rounds({ roundEnds: ['T', 'CT'].map((w, r) => roundEnd(r, w, { is_warmup_period: true })) });
    expect(all).toHaveLength(2);
  });

  it('leaves out the knife round before the match start', () => {
    const all = rounds({
      roundEnds: [roundEnd(0, 'T', { total_rounds_played: 1 }), roundEnd(1, 'CT', { total_rounds_played: 1 }), roundEnd(2, 'CT', { total_rounds_played: 2 })],
      matchStarts: [{ tick: end(0) + 100, total_rounds_played: 0 }],
    });
    expect(all.map((r) => r.end)).toEqual([end(1), end(2)]);
  });

  it('a late restart (after the last round) does not erase the match', () => {
    const all = rounds({
      roundEnds: [roundEnd(0, 'T'), roundEnd(1, 'T')],
      matchStarts: [{ tick: 10, total_rounds_played: 0 }, { tick: end(1) + 500, total_rounds_played: 0 }],
    });
    expect(all).toHaveLength(2);
  });

  it('a round played again after the server restored it replaces the first one', () => {
    const all = rounds({
      roundEnds: [roundEnd(0, 'T'), roundEnd(1, 'T'), roundEnd(2, 'CT', { total_rounds_played: 2 }), roundEnd(3, 'T', { total_rounds_played: 3 })],
    });
    expect(all.map((r) => r.winner)).toEqual(['T', 'CT', 'T']);
    expect(all.map((r) => r.end)).toEqual([end(0), end(2), end(3)]);
  });
});

describe('playerStats', () => {
  const me = (d: ParsedDemo) => playerStats(d, ME);

  it('rounds won and lost per side, with a side change; outcome from the score', () => {
    const d = demo(['T', 'CT', 'CT']);
    for (const row of d.teams) if (row.tick === end(2)) row.team_num = row.team_num === 2 ? 3 : 2; // halftime
    expect(me(d)).toMatchObject({
      roundsWon: 2,
      roundsLost: 1,
      tRoundsWon: 1,
      tRoundsLost: 1,
      ctRoundsWon: 1,
      ctRoundsLost: 0,
      outcome: 'win',
    });
    expect(playerStats(d, CT1).outcome).toBe('loss');
    expect(me(demo(['T', 'CT'])).outcome).toBe('tie');
  });

  it('kills, headshots, assists, flash assists and multi-kills from the events', () => {
    const flash = { assister_steamid: ME, assister_team_num: 2, assistedflash: true };
    const d = demo(['T', 'T'], {
      deaths: [
        death(live(0) + 100, ME, CT1, { headshot: true }),
        death(live(0) + 200, ME, CT2),
        death(live(0) + 300, ME, CT3),
        death(live(1) + 100, T2, CT1, flash),
        death(live(1) + 200, T2, CT2, { ...flash, assistedflash: false }),
        death(live(1) + 300, ME, T3), // team kill: not a kill
      ],
    });
    expect(me(d)).toMatchObject({ kills: 3, tKills: 3, ctKills: 0, headshotKills: 1, assists: 2, flashAssists: 1, multi3k: 1, multi4k: 0 });
  });

  it('kills shortly after the round count (as on the scoreboard), later ones do not, and neither ends up in the next round', () => {
    const d = demo(['T', 'CT'], {
      deaths: [death(end(0) + 150, ME, CT1), death(end(0) + 170, ME, CT2), death(end(0) + 100, CT3, T2)],
    });
    expect(me(d).kills).toBe(1);
    // T2 died after the round was over, so both rounds were survived.
    expect(playerStats(d, T2)).toMatchObject({ roundsSurvived: 2, deaths: 1 });
  });

  it('what a dead player does with a bot they took over is not theirs', () => {
    const d = demo(['CT'], {
      deaths: [
        death(live(0) + 100, CT1, ME),
        death(live(0) + 200, ME, CT1, { attacker_is_controlling_bot: true }),
        death(live(0) + 300, CT2, ME, { user_is_controlling_bot: true }),
      ],
    });
    expect(me(d)).toMatchObject({ kills: 0, deaths: 1, roundsSurvived: 0, openingDeaths: 1 });
  });

  it('killing a bot (a victim without ID and team) counts', () => {
    const d = demo(['T'], { deaths: [{ ...death(live(0) + 100, ME, CT1), user_steamid: null, user_team_num: null }] });
    expect(me(d).kills).toBe(1);
  });

  it('opening duel: only the first enemy kill of the round', () => {
    const d = demo(['T'], {
      deaths: [
        death(live(0) + 50, null, T3), // fell: not a duel
        death(live(0) + 100, ME, CT1),
        death(live(0) + 200, T2, CT2),
      ],
    });
    expect(me(d)).toMatchObject({ openingKills: 1, openingDeaths: 0 });
    expect(playerStats(d, CT1)).toMatchObject({ openingKills: 0, openingDeaths: 1 });
    expect(playerStats(d, T2).openingKills).toBe(0);
  });

  it.each([
    ['exactly 5 seconds', seconds(5), 1],
    ['just over 5 seconds', seconds(5) + 1, 0],
  ])('trade kill %s after the teammate died', (_, delay, expected) => {
    const first = live(0) + 100;
    const d = demo(['CT'], { deaths: [death(first, CT1, T2), death(first + delay, ME, CT1)] });
    expect(me(d).tradeKills).toBe(expected);
    // T2's death was traded, or not: that is the T in KAST.
    expect(playerStats(d, T2).kastRounds).toBe(expected);
  });

  it('killing someone else than the killer is not a trade', () => {
    const d = demo(['CT'], { deaths: [death(live(0) + 100, CT1, T2), death(live(0) + 110, ME, CT2)] });
    expect(me(d).tradeKills).toBe(0);
  });

  describe('KAST: each way alone is enough', () => {
    const myDeath = death(live(0) + 5000, CT3, ME);
    it.each<[string, DeathEvent[], number]>([
      ['kill', [death(live(0) + 100, ME, CT1), myDeath], 1],
      ['assist', [death(live(0) + 100, T2, CT1, { assister_steamid: ME, assister_team_num: 2 }), myDeath], 1],
      ['survived', [], 1],
      ['traded', [myDeath, death(myDeath.tick + 64, T2, CT3)], 1],
      ['none of them', [myDeath], 0],
    ])('%s', (_, deaths, expected) => {
      expect(me(demo(['CT'], { deaths })).kastRounds).toBe(expected);
    });
  });

  describe('clutch', () => {
    /** ME is left alone against CT2 and CT3. */
    const oneVsTwo = [death(live(0) + 100, CT1, T2), death(live(0) + 200, ME, CT1), death(live(0) + 300, CT2, T3)];

    it('1v2 won', () => {
      const deaths = [...oneVsTwo, death(live(0) + 400, ME, CT2), death(live(0) + 500, ME, CT3)];
      expect(me(demo(['T'], { deaths })).clutchesWon).toBe(1);
    });

    it('1v2 lost', () => {
      const deaths = [...oneVsTwo, death(live(0) + 400, CT2, ME)];
      const d = demo(['CT'], { deaths });
      expect(me(d).clutchesWon).toBe(0);
      expect(playerStats(d, CT2).clutchesWon).toBe(0); // CT3 was alive too: not a clutch
    });

    it('last one alive with no enemy left is not a clutch', () => {
      const deaths = [
        death(live(0) + 100, ME, CT1),
        death(live(0) + 200, ME, CT2),
        death(live(0) + 300, ME, CT3),
        death(live(0) + 400, null, T2),
        death(live(0) + 500, null, T3),
      ];
      expect(me(demo(['T'], { deaths })).clutchesWon).toBe(0);
    });

    it('a teammate who left the server does not count as alive', () => {
      const d = demo(['T'], { deaths: [death(live(0) + 100, CT1, T2), death(live(0) + 200, ME, CT1)] });
      for (const row of d.teams) if (row.steamid === T3) row.is_alive = false; // gone, without a death
      expect(me(d).clutchesWon).toBe(1);
      expect(playerStats(d, T3).roundsSurvived).toBe(0);
    });
  });

  it("damage: capped at the victim's remaining health, enemies only, utility separately", () => {
    const d = demo(['T', 'T'], {
      hurts: [
        hurt(live(0) + 100, T2, CT1, 90, 10), // someone else's damage also lowers the health
        hurt(live(0) + 200, ME, CT1, 115, 0), // AWP on 10 health → 10
        hurt(live(0) + 300, ME, CT2, 30, 70, 'inferno'),
        hurt(live(0) + 400, ME, T3, 50, 50), // team damage
        hurt(live(1) + 100, ME, CT1, 120, 0), // new round, full health → 100
      ],
    });
    expect(me(d)).toMatchObject({ totalDamage: 140, utilityDamage: 30, damagePerRound: 70 });
  });

  it('damage per round has 2 decimals', () => {
    expect(me(demo(['T', 'T', 'T'], { hurts: [hurt(live(0) + 1, ME, CT1, 50, 50)] })).damagePerRound).toBe(16.67);
  });

  it('enemies flashed: not teammates', () => {
    const blind = (victim: string): BlindEvent => ({
      tick: live(0) + 10,
      attacker_steamid: ME,
      attacker_team_num: 2,
      user_steamid: victim,
      user_team_num: START[victim],
    });
    expect(me(demo(['T'], { blinds: [blind(CT1), blind(CT2), blind(T2)] })).enemiesFlashed).toBe(2);
  });

  describe("CS2's counters", () => {
    const deaths = [death(live(0) + 100, ME, CT1)];
    const counters: CounterRow = {
      steamid: ME,
      kills_total: 21,
      deaths_total: 14,
      assists_total: 5,
      headshot_kills_total: 9,
      damage_total: 2001,
      utility_damage_total: 120,
      enemies_flashed_total: 7,
      mvps: 3,
      '3k_rounds_total': 2,
      '4k_rounds_total': 1,
      ace_rounds_total: 1,
    };

    it('win over the calculated values; side kills stay calculated', () => {
      expect(me(demo(['T', 'T'], { deaths }, { counters: [counters] }))).toMatchObject({
        kills: 21,
        deaths: 14,
        assists: 5,
        headshotKills: 9,
        totalDamage: 2001,
        damagePerRound: 1000.5,
        utilityDamage: 120,
        enemiesFlashed: 7,
        mvps: 3,
        multi3k: 2,
        multi4k: 1,
        multi5k: 1,
        tKills: 1,
      });
    });

    it('a counter of 0 is a value, not a missing one', () => {
      expect(me(demo(['T'], { deaths }, { counters: [{ ...counters, kills_total: 0 }] })).kills).toBe(0);
    });

    it('missing (the player left early) → calculated', () => {
      const mvps = [{ tick: end(0) + 5, user_steamid: ME }];
      expect(me(demo(['T'], { deaths, mvps }, { counters: [{ ...counters, steamid: T2 }] }))).toMatchObject({ kills: 1, deaths: 0, mvps: 1 });
    });
  });

  it('no names and only the contract fields in the result', () => {
    const stats = me(demo(['T']));
    expect(Object.values(stats).filter((v) => typeof v === 'string')).toEqual([ME, 'win']);
    expect(Object.keys(stats)).toHaveLength(29);
  });
});

describe('players', () => {
  it('a player with 0 rounds, a spectator and a bot are left out', () => {
    const d = demo(['T']);
    const spectator = id(7);
    d.teams.push(
      { tick: end(0), steamid: spectator, team_num: 1, is_alive: false },
      { tick: end(0), steamid: '0', team_num: 2, is_alive: true },
    );
    expect([...playersInDemo(d).keys()].sort()).toEqual(Object.keys(START).sort());
  });

  it("a player who left before the round ended is found through their own events", () => {
    const d = demo(['T'], { deaths: [death(live(0) + 10, CT1, ME)] });
    d.teams = d.teams.filter((t) => t.steamid !== ME);
    expect(playersInDemo(d).get(ME)).toBe(1);
    expect(playerStats(d, ME)).toMatchObject({ roundsWon: 1, deaths: 1 });
  });

  it('more than 10 players (a substitute): the fewest rounds go, never the uploader', () => {
    const played = new Map(Array.from({ length: 12 }, (_, i) => [`p${i}`, i + 1] as [string, number]));
    const selected = selectPlayers(played, 'p0');
    expect(selected).toHaveLength(10);
    expect(selected).toContain('p0');
    expect(selected).not.toContain('p1');
    expect(selected).not.toContain('p2');
  });
});

describe('dataSourceOf', () => {
  it.each([
    ['FACEIT.com register to play here', 'faceit'],
    ['Valve Counter-Strike 2 eu_north Server', 'matchmaking'],
    ['My LAN server', 'other'],
    ['', 'other'],
  ])('%s → %s', (name, source) => {
    expect(dataSourceOf(name)).toBe(source);
  });
});
