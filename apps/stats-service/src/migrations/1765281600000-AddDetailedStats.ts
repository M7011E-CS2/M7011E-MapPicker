import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stores more of what Leetify sends (CreateStats already ran, so this is a new migration):
 *
 * player_profiles          + Wingman/Renown ranks and Leetify's skill ratings (latest values).
 * player_competitive_ranks   Competitive rank per map, replaced together with the profile.
 * profile_snapshots          One row per profile.imported event: ranks and ratings over time.
 * player_matches           + per-match performance (damage, assists, headshots, multi-kills, CT/T rating).
 *
 * New columns are nullable: older rows and older events don't have the values.
 * Ratings use unsized NUMERIC so Leetify's values are stored exactly, on Leetify's own scale.
 */
export class AddDetailedStats1765281600000 implements MigrationInterface {
  name = 'AddDetailedStats1765281600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE player_profiles
        ADD COLUMN rank_wingman       SMALLINT,
        ADD COLUMN rank_renown        INTEGER,
        ADD COLUMN rating_aim         NUMERIC,
        ADD COLUMN rating_positioning NUMERIC,
        ADD COLUMN rating_utility     NUMERIC,
        ADD COLUMN rating_clutch      NUMERIC,
        ADD COLUMN rating_opening     NUMERIC,
        ADD COLUMN rating_ct_leetify  NUMERIC,
        ADD COLUMN rating_t_leetify   NUMERIC
    `);
    await queryRunner.query(`
      CREATE TABLE player_competitive_ranks (
        user_id  UUID        NOT NULL REFERENCES player_profiles (user_id) ON DELETE CASCADE,
        map_name VARCHAR(32) NOT NULL,
        rank     SMALLINT    NOT NULL,
        PRIMARY KEY (user_id, map_name)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE profile_snapshots (
        event_id           VARCHAR(64)  PRIMARY KEY,  -- a duplicate event adds no second row
        user_id            UUID         NOT NULL,
        taken_at           TIMESTAMPTZ  NOT NULL,     -- the event's occurredAt
        winrate            NUMERIC(5,4) NOT NULL,
        total_matches      INTEGER      NOT NULL,
        rank_premier       INTEGER,
        rank_faceit        SMALLINT,
        rank_faceit_elo    INTEGER,
        rank_leetify       NUMERIC,
        rank_wingman       SMALLINT,
        rank_renown        INTEGER,
        rating_aim         NUMERIC,
        rating_positioning NUMERIC,
        rating_utility     NUMERIC,
        rating_clutch      NUMERIC,
        rating_opening     NUMERIC,
        rating_ct_leetify  NUMERIC,
        rating_t_leetify   NUMERIC
      )
    `);
    // Every read is "this user's snapshots, in time order".
    await queryRunner.query(`CREATE INDEX profile_snapshots_user_time ON profile_snapshots (user_id, taken_at)`);
    await queryRunner.query(`
      ALTER TABLE player_matches
        ADD COLUMN assists           SMALLINT,
        ADD COLUMN headshot_kills    SMALLINT,
        ADD COLUMN total_damage      INTEGER,
        ADD COLUMN damage_per_round  NUMERIC,
        ADD COLUMN rounds_survived   SMALLINT,
        ADD COLUMN mvps              SMALLINT,
        ADD COLUMN multi3k           SMALLINT,
        ADD COLUMN multi4k           SMALLINT,
        ADD COLUMN multi5k           SMALLINT,
        ADD COLUMN ct_leetify_rating NUMERIC,
        ADD COLUMN t_leetify_rating  NUMERIC
    `);
    // GET /me/matches lists the newest matches first.
    await queryRunner.query(`CREATE INDEX player_matches_user_finished ON player_matches (user_id, finished_at DESC)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX player_matches_user_finished`);
    await queryRunner.query(`
      ALTER TABLE player_matches
        DROP COLUMN assists, DROP COLUMN headshot_kills, DROP COLUMN total_damage,
        DROP COLUMN damage_per_round, DROP COLUMN rounds_survived, DROP COLUMN mvps,
        DROP COLUMN multi3k, DROP COLUMN multi4k, DROP COLUMN multi5k,
        DROP COLUMN ct_leetify_rating, DROP COLUMN t_leetify_rating
    `);
    await queryRunner.query(`DROP TABLE profile_snapshots`);
    await queryRunner.query(`DROP TABLE player_competitive_ranks`);
    await queryRunner.query(`
      ALTER TABLE player_profiles
        DROP COLUMN rank_wingman, DROP COLUMN rank_renown,
        DROP COLUMN rating_aim, DROP COLUMN rating_positioning, DROP COLUMN rating_utility,
        DROP COLUMN rating_clutch, DROP COLUMN rating_opening,
        DROP COLUMN rating_ct_leetify, DROP COLUMN rating_t_leetify
    `);
  }
}
