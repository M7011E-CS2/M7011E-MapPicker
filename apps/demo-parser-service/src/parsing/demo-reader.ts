import { parseEvents, parseHeader, parseTicks } from '@laihoe/demoparser2';
import type { DemoDataSource, DemoFailReason, DemoPlayerStats } from 'contracts';
import {
  type CounterRow,
  type DemoEvents,
  type ParsedDemo,
  type TeamRow,
  TICKS_PER_SECOND,
  dataSourceOf,
  findRounds,
  playerStats,
  playersInDemo,
  selectPlayers,
} from './demo-stats.js';
import { matchKey } from './match-key.js';

/** What the child process sends back: the match, or why there is none. Never names or error text. */
export type ParseResult =
  | { ok: true; matchKey: string; mapName: string; dataSource: DemoDataSource; players: DemoPlayerStats[] }
  | { ok: false; reason: DemoFailReason };

/** CS2's own counters, by the parser's property names. */
const COUNTERS = [
  'kills_total',
  'deaths_total',
  'assists_total',
  'headshot_kills_total',
  'damage_total',
  'utility_damage_total',
  'enemies_flashed_total',
  'mvps',
  '3k_rounds_total',
  '4k_rounds_total',
  'ace_rounds_total',
];

/** map_name is stored in 32 characters. Workshop maps are "workshop/<id>/<map>": only the map matters. */
function mapNameOf(header: { map_name?: string }): string {
  return (header.map_name?.split('/').pop() || 'unknown').slice(0, 32);
}

/** Reads the events with one pass over the file (parseEvents), instead of one pass per event. */
function readEvents(path: string): DemoEvents {
  const rows = parseEvents(
    path,
    [
      'begin_new_match',
      'round_announce_match_start',
      'round_end',
      'round_freeze_end',
      'player_death',
      'player_hurt',
      'player_blind',
      'round_mvp',
    ],
    ['team_num', 'is_controlling_bot'],
    ['total_rounds_played', 'is_warmup_period'],
  ) as { event_name: string }[];
  const named = <E>(...names: string[]) => rows.filter((row) => names.includes(row.event_name)) as unknown as E[];
  return {
    matchStarts: named('begin_new_match', 'round_announce_match_start'),
    roundEnds: named('round_end'),
    freezeEnds: named('round_freeze_end'),
    deaths: named('player_death'),
    hurts: named('player_hurt'),
    blinds: named('player_blind'),
    mvps: named('round_mvp'),
  };
}

/** Parses the demo at `path`. Blocks for several seconds, so it only runs in the child process. */
export function readDemo(path: string, uploader: string): ParseResult {
  const events = readEvents(path);
  const rounds = findRounds(events);
  if (rounds.length === 0) return { ok: false, reason: 'INCOMPLETE' };

  const lastEnd = rounds[rounds.length - 1].end;
  const teams = parseTicks(path, ['team_num', 'is_alive'], rounds.map((r) => r.end)) as TeamRow[];
  // One second after the end, when CS2 has updated the scoreboard. If the recording stops before
  // that there are no rows, and every value is calculated instead.
  const counters = parseTicks(path, COUNTERS, [lastEnd + TICKS_PER_SECOND]) as CounterRow[];
  const demo: ParsedDemo = { rounds, events, teams, counters };

  const played = playersInDemo(demo);
  if (!played.has(uploader)) return { ok: false, reason: 'PLAYER_NOT_IN_DEMO' };

  const header = parseHeader(path) as { map_name?: string; server_name?: string };
  const mapName = mapNameOf(header);
  return {
    ok: true,
    matchKey: matchKey(mapName, [...played.keys()], rounds.map((r) => r.winner)),
    mapName,
    dataSource: dataSourceOf(header.server_name ?? ''),
    players: selectPlayers(played, uploader).map((steam64Id) => playerStats(demo, steam64Id)),
  };
}
