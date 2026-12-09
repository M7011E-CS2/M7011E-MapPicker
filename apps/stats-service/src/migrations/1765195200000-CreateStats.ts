import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates stats-service's two tables. TypeORM records applied migrations in the
 * `migrations` table, so this runs only once per database.
 *
 * player_profiles: one row per user, overwritten by newer profile.imported events.
 * player_matches:  one row per (user, match). A finished match never changes, so a
 *                  duplicate event can't add a second row (primary key).
 * Per-map stats are computed from player_matches when asked (GROUP BY map_name).
 */
export class CreateStats1765195200000 implements MigrationInterface {
  name = 'CreateStats1765195200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE player_profiles (
        user_id            UUID PRIMARY KEY,
        winrate            NUMERIC(5,4) NOT NULL,
        total_matches      INTEGER NOT NULL,
        rank_premier       INTEGER,
        rank_faceit        SMALLINT,
        rank_faceit_elo    INTEGER,
        rank_leetify       NUMERIC(6,3),
        source_occurred_at TIMESTAMPTZ NOT NULL,
        updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE player_matches (
        user_id        UUID NOT NULL,
        match_id       VARCHAR(64) NOT NULL,
        finished_at    TIMESTAMPTZ NOT NULL,
        map_name       VARCHAR(32) NOT NULL,
        data_source    VARCHAR(32) NOT NULL,
        outcome        VARCHAR(4) NOT NULL CHECK (outcome IN ('win', 'loss', 'tie')),
        rounds_won     SMALLINT NOT NULL,
        rounds_lost    SMALLINT NOT NULL,
        kills          SMALLINT NOT NULL,
        deaths         SMALLINT NOT NULL,
        leetify_rating NUMERIC(6,4) NOT NULL,
        PRIMARY KEY (user_id, match_id)
      )
    `);
    // Every read is "this user's matches, grouped by map".
    await queryRunner.query(`CREATE INDEX player_matches_user_map ON player_matches (user_id, map_name)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE player_matches`);
    await queryRunner.query(`DROP TABLE player_profiles`);
  }
}
