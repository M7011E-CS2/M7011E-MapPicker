import type { DemoDataSource, DemoPlayerStats, MatchOutcome } from 'contracts';
import type { Side } from './match-key.js';

/**
 * Turns the parsed demo into stats. Pure functions: no files, no parser, so every rule is unit tested.
 * The definition of each stat is written next to its field in `DemoPlayerStats` (packages/contracts).
 */

/** CS2's team numbers. 0 and 1 are "unassigned" and "spectator". */
const T = 2;
const CT = 3;
/** CS2 demos run at 64 ticks per second. */
export const TICKS_PER_SECOND = 64;
/** A kill trades a teammate's death if it comes at most this long after it. */
const TRADE_TICKS = 5 * TICKS_PER_SECOND;
/**
 * CS2 keeps counting kills and deaths for a moment after a round ends. 2.5 seconds was measured
 * against its own counters on real demos: a kill at +153 ticks counted, a death at +177 did not.
 */
const GRACE_TICKS = 2.5 * TICKS_PER_SECOND;
const FULL_HEALTH = 100;
/** Weapon names in player_hurt that count as utility: grenades, and the fire they leave ("inferno"). */
const UTILITY = new Set(['hegrenade', 'inferno', 'molotov', 'incgrenade', 'flashbang', 'smokegrenade', 'decoy']);
/** Same rule as the other services: 7656119 + 10 digits. Leaves out bots ("0") and SourceTV. */
const STEAM64_ID = /^7656119\d{10}$/;
/** demo.parsed carries at most this many players. */
export const MAX_PLAYERS = 10;

// ------------------------------------------------------------------ input (names as in the parser)

interface GameEvent {
  tick: number;
  is_warmup_period?: boolean | null;
}
export interface RoundEndEvent extends GameEvent {
  /** 2 / 3 or "T" / "CT"; null when the "round" had no winner (e.g. the start of the recording). */
  winner: number | string | null;
  /** Rounds finished in this match so far. Starts over when the match restarts. */
  total_rounds_played: number;
}
export interface MatchStartEvent extends GameEvent {
  total_rounds_played: number;
}
export interface DeathEvent extends GameEvent {
  user_steamid: string | null;
  user_team_num: number | null;
  attacker_steamid: string | null;
  attacker_team_num: number | null;
  assister_steamid: string | null;
  assister_team_num: number | null;
  /**
   * A dead player can take over a bot (a bot replaces a player who left). The event then carries the
   * human's Steam64 ID, but CS2 doesn't count it for them, so it isn't counted here either.
   */
  user_is_controlling_bot?: boolean | null;
  attacker_is_controlling_bot?: boolean | null;
  assister_is_controlling_bot?: boolean | null;
  assistedflash: boolean;
  headshot: boolean;
}
export interface HurtEvent extends GameEvent {
  user_steamid: string | null;
  user_team_num: number | null;
  attacker_steamid: string | null;
  attacker_team_num: number | null;
  dmg_health: number;
  /** The victim's health after this hit. */
  health: number;
  weapon: string;
}
export interface BlindEvent extends GameEvent {
  user_steamid: string | null;
  user_team_num: number | null;
  attacker_steamid: string | null;
  attacker_team_num: number | null;
}
export interface MvpEvent extends GameEvent {
  user_steamid: string | null;
}
/** One player at the tick a round ended. */
export interface TeamRow {
  tick: number;
  steamid: string;
  team_num: number | null;
  is_alive: boolean | null;
}
/** CS2's own scoreboard counters for one player, read shortly after the last round. */
export interface CounterRow {
  steamid: string;
  kills_total?: number | null;
  deaths_total?: number | null;
  assists_total?: number | null;
  headshot_kills_total?: number | null;
  damage_total?: number | null;
  utility_damage_total?: number | null;
  enemies_flashed_total?: number | null;
  mvps?: number | null;
  '3k_rounds_total'?: number | null;
  '4k_rounds_total'?: number | null;
  ace_rounds_total?: number | null;
}

export interface DemoEvents {
  matchStarts: MatchStartEvent[];
  roundEnds: RoundEndEvent[];
  freezeEnds: GameEvent[];
  deaths: DeathEvent[];
  hurts: HurtEvent[];
  blinds: BlindEvent[];
  mvps: MvpEvent[];
}

/** A finished round that counts. */
export interface Round {
  winner: Side;
  /** When the freeze time ended and players could move. */
  liveFrom: number;
  end: number;
}

/** Everything playerStats needs: the counting rounds, the events, and who was on which side. */
export interface ParsedDemo {
  rounds: Round[];
  events: DemoEvents;
  teams: TeamRow[];
  counters: CounterRow[];
}

// ------------------------------------------------------------------ rounds

function toSide(value: number | string | null | undefined): Side | null {
  if (value === T || value === 'T') return 'T';
  if (value === CT || value === 'CT') return 'CT';
  return null;
}

/**
 * The rounds that count, in order. Dropped are:
 * - warmup rounds. Some demos mark everything as warmup; then the mark means nothing and is ignored.
 * - "rounds" without a winner.
 * - rounds before the match started (e.g. the knife round). A start event only counts if a round was
 *   finished after it, so a restart after the match (a late restart) doesn't erase the match.
 * - rounds that were played again: total_rounds_played starts over when the match restarts and goes
 *   back when the server restores a round, so a later round with the same or a lower number replaces them.
 */
export function findRounds(events: Pick<DemoEvents, 'roundEnds' | 'matchStarts' | 'freezeEnds'>): Round[] {
  const byTick = [...events.roundEnds].sort((a, b) => a.tick - b.tick);
  const live = byTick.filter((e) => !e.is_warmup_period);
  const ends = (live.some((e) => toSide(e.winner)) ? live : byTick).filter((e) => toSide(e.winner));
  if (ends.length === 0) return [];

  const lastEnd = ends[ends.length - 1].tick;
  const starts = events.matchStarts.filter((e) => e.total_rounds_played === 0 && e.tick < lastEnd).map((e) => e.tick);
  const matchStart = Math.max(0, ...starts);

  const kept: { event: RoundEndEvent; previousEnd: number }[] = [];
  let previousEnd = matchStart;
  for (const event of ends) {
    if (event.tick <= matchStart) continue;
    while (kept.length > 0 && kept[kept.length - 1].event.total_rounds_played >= event.total_rounds_played) kept.pop();
    kept.push({ event, previousEnd });
    previousEnd = event.tick;
  }

  return kept.map(({ event, previousEnd: from }) => {
    const freezeEnds = events.freezeEnds.filter((f) => f.tick > from && f.tick <= event.tick).map((f) => f.tick);
    return {
      winner: toSide(event.winner) as Side,
      liveFrom: Math.max(from, ...freezeEnds),
      end: event.tick,
    };
  });
}

/**
 * The events from the moment the round went live until it was decided, plus `graceTicks`, in order.
 * Matched on ticks and not on total_rounds_played, because that number already goes up when the round
 * ends: a kill one second later would land in the next round.
 */
function inRound<E extends GameEvent>(events: E[], round: Round, graceTicks = 0): E[] {
  return events
    .filter((e) => e.tick >= round.liveFrom && e.tick <= round.end + graceTicks)
    .sort((a, b) => a.tick - b.tick);
}

// ------------------------------------------------------------------ teams

/**
 * True if someone on `attacker`'s team did this to the other team. False for team damage, suicides
 * and world damage (no attacker). A victim without a team is a bot that replaced a player who left:
 * the parser gives it no team, and CS2 counts it as an enemy.
 */
function isAgainstEnemy(attacker: number | null, victim: number | null): boolean {
  const side = toSide(attacker);
  return side !== null && side !== toSide(victim);
}

/**
 * Who played on which side in a round: the teams at the round's end. A player who left before that is
 * not in them, so their side is taken from their own kills, deaths and damage in the round.
 */
function sidesInRound(demo: ParsedDemo, round: Round): Map<string, Side> {
  const sides = new Map<string, Side>();
  const add = (steamId: string | null, team: number | null) => {
    const side = toSide(team);
    if (steamId && side && STEAM64_ID.test(steamId) && !sides.has(steamId)) sides.set(steamId, side);
  };
  for (const row of demo.teams) if (row.tick === round.end) add(row.steamid, row.team_num);
  for (const event of [...inRound(demo.events.deaths, round), ...inRound(demo.events.hurts, round)]) {
    add(event.user_steamid, event.user_team_num);
    add(event.attacker_steamid, event.attacker_team_num);
  }
  return sides;
}

/**
 * The players who took part in the round: died in it, or were alive at its end. Someone who left the
 * server keeps their team but does neither.
 */
function presentInRound(demo: ParsedDemo, round: Round, sides: Map<string, Side>): Map<string, Side> {
  const present = new Set(demo.teams.filter((t) => t.tick === round.end && t.is_alive).map((t) => t.steamid));
  for (const death of inRound(demo.events.deaths, round)) if (death.user_steamid) present.add(death.user_steamid);
  return new Map([...sides].filter(([steamId]) => present.has(steamId)));
}

/** Every player who played at least one round, with the number of rounds they played. */
export function playersInDemo(demo: ParsedDemo): Map<string, number> {
  const rounds = new Map<string, number>();
  for (const round of demo.rounds) {
    for (const steamId of sidesInRound(demo, round).keys()) rounds.set(steamId, (rounds.get(steamId) ?? 0) + 1);
  }
  return rounds;
}

/**
 * The players to publish: at most MAX_PLAYERS. A match with a substitute has more; then the ones who
 * played the fewest rounds are left out, but never the uploader.
 */
export function selectPlayers(played: Map<string, number>, uploader: string): string[] {
  const rank = (steamId: string) => (steamId === uploader ? Infinity : (played.get(steamId) ?? 0));
  return [...played.keys()].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(b) - rank(a))).slice(0, MAX_PLAYERS);
}

// ------------------------------------------------------------------ one player

/** All stats of one player. Rounds the player was not in are skipped. */
export function playerStats(demo: ParsedDemo, steam64Id: string): DemoPlayerStats {
  const { rounds, events } = demo;
  const won = { T: 0, CT: 0 };
  const lost = { T: 0, CT: 0 };
  const sideKills = { T: 0, CT: 0 };
  /** Calculated versions of the values CS2 counts itself. */
  const own = { kills: 0, deaths: 0, assists: 0, headshotKills: 0, damage: 0, utilityDamage: 0, flashed: 0, mvps: 0 };
  const multi = { 3: 0, 4: 0, 5: 0 };
  let roundsSurvived = 0;
  let openingKills = 0;
  let openingDeaths = 0;
  let tradeKills = 0;
  let kastRounds = 0;
  let flashAssists = 0;
  let clutchesWon = 0;

  for (const round of rounds) {
    const sides = sidesInRound(demo, round);
    const side = sides.get(steam64Id);
    if (!side) continue; // not in this round

    if (round.winner === side) won[side]++;
    else lost[side]++;

    // What the scoreboard counts, including the short time after the round.
    const scored = inRound(events.deaths, round, GRACE_TICKS);
    const myKills = scored.filter(
      (d) =>
        d.attacker_steamid === steam64Id &&
        !d.attacker_is_controlling_bot &&
        isAgainstEnemy(d.attacker_team_num, d.user_team_num),
    );
    const myAssists = scored.filter(
      (d) =>
        d.assister_steamid === steam64Id &&
        !d.assister_is_controlling_bot &&
        isAgainstEnemy(d.assister_team_num, d.user_team_num),
    );

    sideKills[side] += myKills.length;
    own.kills += myKills.length;
    own.headshotKills += myKills.filter((d) => d.headshot).length;
    own.assists += myAssists.length;
    flashAssists += myAssists.filter((d) => d.assistedflash).length;
    if (scored.some((d) => d.user_steamid === steam64Id && !d.user_is_controlling_bot)) own.deaths++;
    if (myKills.length >= 5) multi[5]++;
    else if (myKills.length === 4) multi[4]++;
    else if (myKills.length === 3) multi[3]++;

    const damage = damageInRound(inRound(events.hurts, round, GRACE_TICKS), steam64Id);
    own.damage += damage.total;
    own.utilityDamage += damage.utility;
    own.flashed += inRound(events.blinds, round, GRACE_TICKS).filter(
      (b) => b.attacker_steamid === steam64Id && isAgainstEnemy(b.attacker_team_num, b.user_team_num),
    ).length;

    // From here on only what happened before the round was decided, and only players in their own body.
    const deaths = inRound(events.deaths, round).filter((d) => !d.user_is_controlling_bot);
    const kills = deaths.filter(
      (d) => !d.attacker_is_controlling_bot && isAgainstEnemy(d.attacker_team_num, d.user_team_num),
    );
    const myDeath = deaths.find((d) => d.user_steamid === steam64Id);
    const present = presentInRound(demo, round, sides);
    const survived = present.has(steam64Id) && !myDeath;
    if (survived) roundsSurvived++;

    if (kills[0]?.attacker_steamid === steam64Id) openingKills++;
    if (kills[0]?.user_steamid === steam64Id) openingDeaths++;

    tradeKills += kills.filter((k) => k.attacker_steamid === steam64Id && tradesTeammate(k, kills)).length;
    const traded =
      myDeath !== undefined &&
      kills.some(
        (k) =>
          k.user_steamid === myDeath.attacker_steamid &&
          k.attacker_team_num === myDeath.user_team_num &&
          isWithinTrade(myDeath, k),
      );
    if (myKills.length > 0 || myAssists.length > 0 || survived || traded) kastRounds++;

    if (round.winner === side && wasLastAlive(steam64Id, side, present, deaths)) clutchesWon++;
  }

  // MVP is announced just after a round ends, so it is counted over the match, not per round.
  const matchStart = rounds[0]?.liveFrom ?? 0;
  own.mvps = events.mvps.filter((m) => m.user_steamid === steam64Id && m.tick > matchStart).length;

  const roundsWon = won.T + won.CT;
  const roundsLost = lost.T + lost.CT;
  // CS2's own counters win: they are what the scoreboard showed. Missing = the player left early.
  const counters = demo.counters.find((c) => c.steamid === steam64Id);
  const totalDamage = counters?.damage_total ?? own.damage;
  return {
    steam64Id,
    outcome: outcomeOf(roundsWon, roundsLost),
    roundsWon,
    roundsLost,
    kills: counters?.kills_total ?? own.kills,
    deaths: counters?.deaths_total ?? own.deaths,
    assists: counters?.assists_total ?? own.assists,
    headshotKills: counters?.headshot_kills_total ?? own.headshotKills,
    totalDamage,
    damagePerRound: Math.round((totalDamage / Math.max(1, roundsWon + roundsLost)) * 100) / 100,
    roundsSurvived,
    mvps: counters?.mvps ?? own.mvps,
    multi3k: counters?.['3k_rounds_total'] ?? multi[3],
    multi4k: counters?.['4k_rounds_total'] ?? multi[4],
    multi5k: counters?.ace_rounds_total ?? multi[5],
    ctRoundsWon: won.CT,
    ctRoundsLost: lost.CT,
    tRoundsWon: won.T,
    tRoundsLost: lost.T,
    ctKills: sideKills.CT,
    tKills: sideKills.T,
    openingKills,
    openingDeaths,
    tradeKills,
    kastRounds,
    utilityDamage: counters?.utility_damage_total ?? own.utilityDamage,
    flashAssists,
    enemiesFlashed: counters?.enemies_flashed_total ?? own.flashed,
    clutchesWon,
  };
}

function outcomeOf(won: number, lost: number): MatchOutcome {
  if (won === lost) return 'tie';
  return won > lost ? 'win' : 'loss';
}

/** `later` came at most 5 seconds after `earlier`. */
function isWithinTrade(earlier: DeathEvent, later: DeathEvent): boolean {
  return later.tick >= earlier.tick && later.tick - earlier.tick <= TRADE_TICKS;
}

/** The victim of `kill` had killed a teammate of the killer at most 5 seconds before. */
function tradesTeammate(kill: DeathEvent, kills: DeathEvent[]): boolean {
  return kills.some(
    (k) =>
      k.attacker_steamid === kill.user_steamid &&
      k.user_team_num === kill.attacker_team_num &&
      isWithinTrade(k, kill),
  );
}

/**
 * Health damage by the player to enemies in one round. A hit can report more damage than the victim
 * had health left (an AWP shot on a player with 10 health), so each hit is capped at what was left.
 */
function damageInRound(hurts: HurtEvent[], steam64Id: string): { total: number; utility: number } {
  const health = new Map<string, number>();
  let total = 0;
  let utility = 0;
  for (const hurt of hurts) {
    const victim = hurt.user_steamid ?? '';
    const damage = Math.min(hurt.dmg_health, health.get(victim) ?? FULL_HEALTH);
    health.set(victim, hurt.health);
    if (hurt.attacker_steamid !== steam64Id || !isAgainstEnemy(hurt.attacker_team_num, hurt.user_team_num)) continue;
    total += damage;
    if (UTILITY.has(hurt.weapon)) utility += damage;
  }
  return { total, utility };
}

/** The player was at some point the only one alive on their team while at least one enemy lived. */
function wasLastAlive(steam64Id: string, side: Side, present: Map<string, Side>, deaths: DeathEvent[]): boolean {
  const alive = new Map(present);
  const count = (wanted: Side) => [...alive.values()].filter((s) => s === wanted).length;
  const enemy: Side = side === 'T' ? 'CT' : 'T';
  for (const death of deaths) {
    if (death.user_steamid) alive.delete(death.user_steamid);
    if (!alive.has(steam64Id)) return false;
    if (count(side) === 1 && count(enemy) > 0) return true;
  }
  return false;
}

/** From the server name in the demo's header, e.g. "FACEIT.com …" or "Valve Counter-Strike 2 … Server". */
export function dataSourceOf(serverName: string): DemoDataSource {
  const name = serverName.toLowerCase();
  if (name.includes('faceit')) return 'faceit';
  if (name.includes('valve')) return 'matchmaking';
  return 'other';
}
