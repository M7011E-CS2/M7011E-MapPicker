import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { DemoParsedEvent, ImportedMatch, MapStatsSnapshot, ProfileImportedEvent } from 'contracts';
import { DataSource, type EntityManager, In, Repository } from 'typeorm';
import { CompetitiveRank } from './competitive-rank.entity.js';
import { DemoMatch } from './demo-match.entity.js';
import { PlayerMatch } from './player-match.entity.js';
import { PlayerProfile } from './player-profile.entity.js';
import { ProfileSnapshot } from './profile-snapshot.entity.js';
import { RegisteredPlayer } from './registered-player.entity.js';

/** One row of the per-map query. */
export interface MapStats {
  mapName: string;
  matches: number;
  wins: number;
  losses: number;
  ties: number;
  winrate: number;
  kills: number;
  deaths: number;
  headshotPercentage: number | null;
  averageDamagePerRound: number | null;
  /** Rounds played on the map, over all its matches. */
  rounds: number;
  /** The player's own Leetify Rating on the map, averaged by MapPick (weighted by rounds). null = no rounds. */
  averageLeetifyRating: number | null;
  multi3k: number;
  multi4k: number;
  multi5k: number;
  lastPlayedAt: Date;
}

/** The profile with its per-map Competitive ranks. */
export interface ProfileWithRanks {
  profile: PlayerProfile;
  competitiveRanks: CompetitiveRank[];
}

/** Filters for the history and match lists. */
export interface HistoryQuery {
  from?: Date;
  to?: Date;
}
export interface MatchQuery {
  map?: string;
  limit: number;
  /** How many matches to skip first (for paging). */
  offset: number;
}

/** Profile columns shared by player_profiles and profile_snapshots, in parameter order. */
const PROFILE_COLUMNS = [
  'winrate',
  'total_matches',
  'rank_premier',
  'rank_faceit',
  'rank_faceit_elo',
  'rank_leetify',
  'rank_wingman',
  'rank_renown',
  'rating_aim',
  'rating_positioning',
  'rating_utility',
  'rating_clutch',
  'rating_opening',
  'rating_ct_leetify',
  'rating_t_leetify',
] as const;

/** player_matches columns written by addMatches, in parameter order. */
const MATCH_COLUMNS = [
  'steam64_id',
  'match_id',
  'finished_at',
  'map_name',
  'data_source',
  'outcome',
  'rounds_won',
  'rounds_lost',
  'kills',
  'deaths',
  'leetify_rating',
  'assists',
  'headshot_kills',
  'total_damage',
  'damage_per_round',
  'rounds_survived',
  'mvps',
  'multi3k',
  'multi4k',
  'multi5k',
  'ct_leetify_rating',
  't_leetify_rating',
] as const;
const MATCH_DETAIL_COLUMNS = MATCH_COLUMNS.slice(MATCH_COLUMNS.indexOf('assists'));


function placeholders(from: number, count: number): string {
  return Array.from({ length: count }, (_, i) => `$${from + i}`).join(', ');
}

/**
 * All database access for stats-service. Every query is parameterized ($1, $2, …):
 * values are never concatenated into SQL (AGENTS.md security rules).
 */
@Injectable()
export class StatsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(PlayerProfile) private readonly profiles: Repository<PlayerProfile>,
    @InjectRepository(PlayerMatch) private readonly matches: Repository<PlayerMatch>,
    @InjectRepository(CompetitiveRank) private readonly competitiveRanks: Repository<CompetitiveRank>,
    @InjectRepository(ProfileSnapshot) private readonly snapshots: Repository<ProfileSnapshot>,
    @InjectRepository(DemoMatch) private readonly demoMatches: Repository<DemoMatch>,
  ) {}

  /**
   * Store a profile.imported event, in one transaction:
   * 1. Always add it to the history (profile_snapshots). A duplicate event adds nothing
   *    (event_id is the key); an out-of-order event just lands at its own time.
   * 2. Upsert player_profiles, but only with NEWER data: the WHERE on the conflict update skips
   *    events older than the stored one.
   * 3. Only if the profile changed: replace the per-map Competitive ranks.
   * Returns false when the event was older and the latest profile did not change.
   */
  async upsertProfile(event: ProfileImportedEvent): Promise<boolean> {
    const values = this.profileValues(event);
    return this.dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO profile_snapshots (event_id, steam64_id, taken_at, ${PROFILE_COLUMNS.join(', ')})
         VALUES ($1, $2, $3, ${placeholders(4, PROFILE_COLUMNS.length)})
         ON CONFLICT (event_id) DO NOTHING`,
        [event.eventId, event.steam64Id, event.occurredAt, ...values],
      );

      const updated: unknown[] = await manager.query(
        `INSERT INTO player_profiles (steam64_id, source_occurred_at, updated_at, ${PROFILE_COLUMNS.join(', ')})
         VALUES ($1, $2, now(), ${placeholders(3, PROFILE_COLUMNS.length)})
         ON CONFLICT (steam64_id) DO UPDATE SET
           ${PROFILE_COLUMNS.map((c) => `${c} = EXCLUDED.${c}`).join(',\n           ')},
           source_occurred_at = EXCLUDED.source_occurred_at,
           updated_at         = now()
         WHERE player_profiles.source_occurred_at < EXCLUDED.source_occurred_at
         RETURNING steam64_id`,
        [event.steam64Id, event.occurredAt, ...values],
      );
      if (updated.length === 0) return false;

      // The newest profile is the truth: its list replaces the old one (absent = no ranks).
      await manager.delete(CompetitiveRank, { steam64Id: event.steam64Id });
      const ranks = event.ranks.competitive ?? [];
      if (ranks.length > 0) {
        await manager.insert(
          CompetitiveRank,
          ranks.map((r) => ({ steam64Id: event.steam64Id, mapName: r.mapName, rank: r.rank })),
        );
      }
      return true;
    });
  }

  /** The event's values in PROFILE_COLUMNS order. Missing optional fields are stored as null. */
  private profileValues(event: ProfileImportedEvent): Array<number | null> {
    const r = event.skillRatings ?? null;
    return [
      event.winrate,
      event.totalMatches,
      event.ranks.premier,
      event.ranks.faceit,
      event.ranks.faceitElo,
      event.ranks.leetify,
      event.ranks.wingman ?? null,
      event.ranks.renown ?? null,
      r?.aim ?? null,
      r?.positioning ?? null,
      r?.utility ?? null,
      r?.clutch ?? null,
      r?.opening ?? null,
      r?.ctLeetify ?? null,
      r?.tLeetify ?? null,
    ];
  }

  /**
   * Store the player's matches in one statement. A match already stored keeps its row: a finished
   * match never changes, so the same event can be handled twice. Only the detail columns are
   * updated, and only where they are still null (COALESCE), so a re-import fills in matches
   * stored before those columns existed and never blanks out values.
   */
  async addMatches(steam64Id: string, matches: ImportedMatch[]): Promise<void> {
    // Postgres refuses ON CONFLICT DO UPDATE on the same row twice in one statement,
    // so a match listed twice in the event is stored once.
    const unique = [...new Map(matches.map((m) => [m.matchId, m])).values()];
    if (unique.length === 0) return;
    const params: unknown[] = [];
    const rows = unique.map((m) => {
      const start = params.length + 1;
      params.push(
        steam64Id,
        m.matchId,
        m.finishedAt,
        m.mapName,
        m.dataSource,
        m.outcome,
        m.roundsWon,
        m.roundsLost,
        m.kills,
        m.deaths,
        m.leetifyRating,
        m.assists ?? null,
        m.headshotKills ?? null,
        m.totalDamage ?? null,
        m.damagePerRound ?? null,
        m.roundsSurvived ?? null,
        m.mvps ?? null,
        m.multi3k ?? null,
        m.multi4k ?? null,
        m.multi5k ?? null,
        m.ctLeetifyRating ?? null,
        m.tLeetifyRating ?? null,
      );
      return `(${placeholders(start, MATCH_COLUMNS.length)})`;
    });
    await this.dataSource.query(
      `INSERT INTO player_matches (${MATCH_COLUMNS.join(', ')})
       VALUES ${rows.join(',\n              ')}
       ON CONFLICT (steam64_id, match_id) DO UPDATE SET
         ${MATCH_DETAIL_COLUMNS.map((c) => `${c} = COALESCE(player_matches.${c}, EXCLUDED.${c})`).join(',\n         ')}`,
      params,
    );
  }

  async findProfile(steam64Id: string): Promise<ProfileWithRanks | null> {
    const profile = await this.profiles.findOneBy({ steam64Id });
    if (!profile) return null;
    const competitiveRanks = await this.competitiveRanks.find({ where: { steam64Id }, order: { mapName: 'ASC' } });
    return { profile, competitiveRanks };
  }

  /** The player's profile snapshots in time order, optionally within [from, to]. */
  history(steam64Id: string, { from, to }: HistoryQuery): Promise<ProfileSnapshot[]> {
    const query = this.snapshots
      .createQueryBuilder('s')
      .where('s.steam64_id = :steam64Id', { steam64Id })
      .orderBy('s.taken_at', 'ASC');
    if (from) query.andWhere('s.taken_at >= :from', { from });
    if (to) query.andWhere('s.taken_at <= :to', { to });
    return query.getMany();
  }

  /** The player's matches, newest first, optionally on one map. */
  listMatches(steam64Id: string, { map, limit, offset }: MatchQuery): Promise<PlayerMatch[]> {
    return this.matches.find({
      where: map ? { steam64Id, mapName: map } : { steam64Id },
      // matchId as a second key: two matches with the same finishedAt would otherwise come back in
      // any order, so between two pages one could be shown twice and another never.
      order: { finishedAt: 'DESC', matchId: 'DESC' },
      skip: offset,
      take: limit,
    });
  }

  /** player.linked: from now on the player's stats may be stored from any demo they are in. */
  async registerPlayer(steam64Id: string, occurredAt: string): Promise<void> {
    await this.setRegistered(this.dataSource.manager, steam64Id, true, occurredAt);
  }

  /** Newer wins, like upsertProfile: the WHERE skips an event older than the stored state. */
  private async setRegistered(manager: EntityManager, steam64Id: string, registered: boolean, occurredAt: string): Promise<void> {
    await manager.query(
      `INSERT INTO registered_players (steam64_id, registered, changed_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (steam64_id) DO UPDATE SET
         registered = EXCLUDED.registered,
         changed_at = EXCLUDED.changed_at
       WHERE registered_players.changed_at < EXCLUDED.changed_at`,
      [steam64Id, registered, occurredAt],
    );
  }

  /**
   * Store a parsed demo for the players we may store: the registered ones, plus the uploader unless
   * they have unlinked since (a demo.parsed that arrives after player.unlinked must not bring deleted
   * data back). Everyone else is dropped. Returns how many rows were added.
   *
   * ON CONFLICT DO NOTHING covers both keys: (demo_id, steam64_id) for a repeated message, and
   * (steam64_id, match_key) for a match the player already has from another upload.
   */
  async addDemoMatch(event: DemoParsedEvent): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      // Makes link/unlink events wait until this transaction ends (other demos don't wait). Without it,
      // an unlink between the check and the insert would delete first and leave the new row behind.
      await manager.query('LOCK TABLE registered_players IN SHARE MODE');
      const known = await manager.findBy(RegisteredPlayer, { steam64Id: In(event.players.map((p) => p.steam64Id)) });
      const registered = new Map(known.map((r) => [r.steam64Id, r.registered]));
      // The uploader without a row counts as registered: demo-service only accepts linked players.
      const allowed = event.players.filter((p) => registered.get(p.steam64Id) ?? p.steam64Id === event.steam64Id);
      if (allowed.length === 0) return 0;

      const result = await manager
        .createQueryBuilder()
        .insert()
        .into(DemoMatch)
        .values(
          allowed.map((player) => ({
            ...player,
            demoId: event.demoId,
            uploadedByPlayer: player.steam64Id === event.steam64Id,
            matchKey: event.matchKey,
            playedAt: new Date(event.playedAt),
            mapName: event.mapName,
            dataSource: event.dataSource,
          })),
        )
        .orIgnore() // ON CONFLICT DO NOTHING
        .returning('demo_id')
        .execute();
      return (result.raw as unknown[]).length;
    });
  }

  /** The player's matches from demos, newest first. */
  listDemoMatches(steam64Id: string, limit: number): Promise<DemoMatch[]> {
    return this.demoMatches.find({ where: { steam64Id }, order: { playedAt: 'DESC' }, take: limit });
  }

  /** Per-map totals for one player, most played map first. Empty array if no matches. */
  async mapStats(steam64Id: string): Promise<MapStats[]> {
    const rows: Array<{
      map_name: string;
      matches: number;
      wins: number;
      losses: number;
      ties: number;
      kills: number;
      deaths: number;
      detail_kills: number | null;
      headshot_kills: number | null;
      total_damage: number | null;
      damage_rounds: number | null;
      rounds: number;
      average_leetify_rating: number | string | null;
      multi3k: number;
      multi4k: number;
      multi5k: number;
      last_played_at: Date;
    }> = await this.dataSource.query(
      `SELECT map_name,
              COUNT(*)::int                                  AS matches,
              COUNT(*) FILTER (WHERE outcome = 'win')::int   AS wins,
              COUNT(*) FILTER (WHERE outcome = 'loss')::int  AS losses,
              COUNT(*) FILTER (WHERE outcome = 'tie')::int   AS ties,
              SUM(kills)::int                                AS kills,
              SUM(deaths)::int                               AS deaths,
              -- Only matches that have the detail counts, so old imports don't skew the ratios.
              SUM(kills) FILTER (WHERE headshot_kills IS NOT NULL)::int                AS detail_kills,
              SUM(headshot_kills)::int                                                 AS headshot_kills,
              SUM(total_damage)::int                                                   AS total_damage,
              SUM(rounds_won + rounds_lost) FILTER (WHERE total_damage IS NOT NULL)::int AS damage_rounds,
              SUM(rounds_won + rounds_lost)::int             AS rounds,
              -- A match's Leetify Rating is already an average per round, so weighting by rounds
              -- makes a long match count more than a short one. NULLIF: no rounds → NULL, not a
              -- division by zero. float8 so the driver returns a number (numeric arrives as text).
              (SUM(leetify_rating * (rounds_won + rounds_lost))
                 / NULLIF(SUM(rounds_won + rounds_lost), 0))::float8                   AS average_leetify_rating,
              COALESCE(SUM(multi3k), 0)::int                 AS multi3k,
              COALESCE(SUM(multi4k), 0)::int                 AS multi4k,
              COALESCE(SUM(multi5k), 0)::int                 AS multi5k,
              MAX(finished_at)                               AS last_played_at
         FROM player_matches
        WHERE steam64_id = $1
        GROUP BY map_name
        ORDER BY matches DESC, map_name`,
      [steam64Id],
    );
    return rows.map((r) => ({
      mapName: r.map_name,
      matches: r.matches,
      wins: r.wins,
      losses: r.losses,
      ties: r.ties,
      winrate: r.matches === 0 ? 0 : r.wins / r.matches,
      kills: r.kills,
      deaths: r.deaths,
      headshotPercentage: r.detail_kills ? (r.headshot_kills ?? 0) / r.detail_kills : null,
      averageDamagePerRound: r.damage_rounds ? (r.total_damage ?? 0) / r.damage_rounds : null,
      rounds: r.rounds,
      // Number(): a number in the API even if the driver ever sends the value as text.
      averageLeetifyRating: r.average_leetify_rating === null ? null : Number(r.average_leetify_rating),
      multi3k: r.multi3k,
      multi4k: r.multi4k,
      multi5k: r.multi5k,
      lastPlayedAt: r.last_played_at,
    }));
  }

  /** The win/loss counts per map that map_winrate.updated carries (same query and order as mapStats). */
  async mapSnapshots(steam64Id: string): Promise<MapStatsSnapshot[]> {
    const maps = await this.mapStats(steam64Id);
    return maps.map(({ mapName, matches, wins, losses, ties }) => ({ mapName, matches, wins, losses, ties }));
  }

  /**
   * GDPR (AGENTS.md rule 10): remove everything stored about the player, in one transaction.
   * Called on player.unlinked, i.e. when no account is linked to this Steam64 ID any more.
   * Also remembers the player as not registered, so later demos don't store them again.
   * Other players' rows from the same demos stay.
   */
  async deletePlayer(steam64Id: string, occurredAt: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.setRegistered(manager, steam64Id, false, occurredAt);
      await manager.delete(DemoMatch, { steam64Id });
      await manager.delete(PlayerMatch, { steam64Id });
      await manager.delete(ProfileSnapshot, { steam64Id });
      await manager.delete(CompetitiveRank, { steam64Id }); // also cascades from the profile
      await manager.delete(PlayerProfile, { steam64Id });
    });
  }
}
