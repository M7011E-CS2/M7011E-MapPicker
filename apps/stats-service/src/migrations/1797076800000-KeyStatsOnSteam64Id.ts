import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Re-keys every stats table on the player's Steam64 ID instead of the Keycloak user id.
 * user-service now owns the mapping user → Steam64 ID; stats-service no longer stores user ids.
 *
 *   player_profiles           PK user_id             → PK steam64_id
 *   player_competitive_ranks  PK (user_id, map)      → PK (steam64_id, map_name), FK to the profile
 *   player_matches            PK (user_id, match_id) → PK (steam64_id, match_id)
 *   profile_snapshots         user_id column         → steam64_id column (PK stays event_id)
 *
 * Existing rows have no Steam64 ID and can't be backfilled (this service never knew it),
 * so the tables are EMPTIED first. Nothing is lost for good: the data is Leetify's and is
 * imported again on the next "Import matches". TypeORM runs a migration in one transaction,
 * so a failure halfway leaves the old schema and data untouched.
 *
 * steam64_id is VARCHAR(17), never a number: 17 digits do not fit exactly in a JS number.
 */
export class KeyStatsOnSteam64Id1797076800000 implements MigrationInterface {
  name = 'KeyStatsOnSteam64Id1797076800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`TRUNCATE player_competitive_ranks, player_matches, profile_snapshots, player_profiles`);

    // The ranks' foreign key points at player_profiles.user_id: drop it before that column goes.
    await queryRunner.query(`ALTER TABLE player_competitive_ranks DROP CONSTRAINT player_competitive_ranks_user_id_fkey`);

    await queryRunner.query(`
      ALTER TABLE player_profiles
        DROP CONSTRAINT player_profiles_pkey,
        DROP COLUMN user_id,
        ADD COLUMN steam64_id VARCHAR(17) NOT NULL,
        ADD CONSTRAINT player_profiles_pkey PRIMARY KEY (steam64_id)
    `);

    await queryRunner.query(`
      ALTER TABLE player_competitive_ranks
        DROP CONSTRAINT player_competitive_ranks_pkey,
        DROP COLUMN user_id,
        ADD COLUMN steam64_id VARCHAR(17) NOT NULL,
        ADD CONSTRAINT player_competitive_ranks_pkey PRIMARY KEY (steam64_id, map_name),
        ADD CONSTRAINT player_competitive_ranks_steam64_id_fkey
          FOREIGN KEY (steam64_id) REFERENCES player_profiles (steam64_id) ON DELETE CASCADE
    `);

    await queryRunner.query(`DROP INDEX player_matches_user_map`);
    await queryRunner.query(`DROP INDEX player_matches_user_finished`);
    await queryRunner.query(`
      ALTER TABLE player_matches
        DROP CONSTRAINT player_matches_pkey,
        DROP COLUMN user_id,
        ADD COLUMN steam64_id VARCHAR(17) NOT NULL,
        ADD CONSTRAINT player_matches_pkey PRIMARY KEY (steam64_id, match_id)
    `);
    // GET /me/maps: "this player's matches, grouped by map".
    await queryRunner.query(`CREATE INDEX player_matches_steam64_map ON player_matches (steam64_id, map_name)`);
    // GET /me/matches: newest first.
    await queryRunner.query(`CREATE INDEX player_matches_steam64_finished ON player_matches (steam64_id, finished_at DESC)`);

    await queryRunner.query(`DROP INDEX profile_snapshots_user_time`);
    await queryRunner.query(`
      ALTER TABLE profile_snapshots
        DROP COLUMN user_id,
        ADD COLUMN steam64_id VARCHAR(17) NOT NULL
    `);
    // GET /me/history: "this player's snapshots, in time order".
    await queryRunner.query(`CREATE INDEX profile_snapshots_steam64_time ON profile_snapshots (steam64_id, taken_at)`);
  }

  /** Back to the user_id (UUID) schema of AddDetailedStats. The rows can't be mapped back either, so they are emptied too. */
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`TRUNCATE player_competitive_ranks, player_matches, profile_snapshots, player_profiles`);

    await queryRunner.query(`DROP INDEX profile_snapshots_steam64_time`);
    await queryRunner.query(`
      ALTER TABLE profile_snapshots
        DROP COLUMN steam64_id,
        ADD COLUMN user_id UUID NOT NULL
    `);
    await queryRunner.query(`CREATE INDEX profile_snapshots_user_time ON profile_snapshots (user_id, taken_at)`);

    await queryRunner.query(`DROP INDEX player_matches_steam64_finished`);
    await queryRunner.query(`DROP INDEX player_matches_steam64_map`);
    await queryRunner.query(`
      ALTER TABLE player_matches
        DROP CONSTRAINT player_matches_pkey,
        DROP COLUMN steam64_id,
        ADD COLUMN user_id UUID NOT NULL,
        ADD CONSTRAINT player_matches_pkey PRIMARY KEY (user_id, match_id)
    `);
    await queryRunner.query(`CREATE INDEX player_matches_user_map ON player_matches (user_id, map_name)`);
    await queryRunner.query(`CREATE INDEX player_matches_user_finished ON player_matches (user_id, finished_at DESC)`);

    await queryRunner.query(`ALTER TABLE player_competitive_ranks DROP CONSTRAINT player_competitive_ranks_steam64_id_fkey`);
    await queryRunner.query(`
      ALTER TABLE player_profiles
        DROP CONSTRAINT player_profiles_pkey,
        DROP COLUMN steam64_id,
        ADD COLUMN user_id UUID NOT NULL,
        ADD CONSTRAINT player_profiles_pkey PRIMARY KEY (user_id)
    `);
    await queryRunner.query(`
      ALTER TABLE player_competitive_ranks
        DROP CONSTRAINT player_competitive_ranks_pkey,
        DROP COLUMN steam64_id,
        ADD COLUMN user_id UUID NOT NULL,
        ADD CONSTRAINT player_competitive_ranks_pkey PRIMARY KEY (user_id, map_name),
        ADD CONSTRAINT player_competitive_ranks_user_id_fkey
          FOREIGN KEY (user_id) REFERENCES player_profiles (user_id) ON DELETE CASCADE
    `);
  }
}
