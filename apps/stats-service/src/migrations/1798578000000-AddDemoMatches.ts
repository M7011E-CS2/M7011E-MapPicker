import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stats from uploaded demos.
 *
 * registered_players: the latest known state per Steam64 ID (player.linked / player.unlinked). An
 *   unlinked player keeps a row with registered = false, so an older player.linked that arrives late
 *   can't register them again.
 * demo_matches: one row per demo and player. Separate from player_matches on purpose: the same match
 *   may also come from Leetify, and a demo has no Leetify rating.
 */
export class AddDemoMatches1798578000000 implements MigrationInterface {
  name = 'AddDemoMatches1798578000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE registered_players (
        steam64_id VARCHAR(17) PRIMARY KEY,
        registered BOOLEAN     NOT NULL,
        changed_at TIMESTAMPTZ NOT NULL
      )
    `);
    // UNIQUE (steam64_id, match_key): a player gets each match once, whoever uploaded it and from
    // whichever recording. match_key identifies the match, demo_id only the upload.
    await queryRunner.query(`
      CREATE TABLE demo_matches (
        demo_id           UUID         NOT NULL,
        steam64_id        VARCHAR(17)  NOT NULL,
        uploaded_by_player BOOLEAN      NOT NULL,
        match_key         CHAR(64)     NOT NULL,
        played_at         TIMESTAMPTZ  NOT NULL,
        map_name          VARCHAR(32)  NOT NULL,
        data_source       VARCHAR(16)  NOT NULL,
        outcome           VARCHAR(4)   NOT NULL,
        rounds_won        SMALLINT     NOT NULL,
        rounds_lost       SMALLINT     NOT NULL,
        kills             SMALLINT     NOT NULL,
        deaths            SMALLINT     NOT NULL,
        assists           SMALLINT     NOT NULL,
        headshot_kills    SMALLINT     NOT NULL,
        total_damage      INTEGER      NOT NULL,
        damage_per_round  NUMERIC(6,2) NOT NULL,
        rounds_survived   SMALLINT     NOT NULL,
        mvps              SMALLINT     NOT NULL,
        multi3k           SMALLINT     NOT NULL,
        multi4k           SMALLINT     NOT NULL,
        multi5k           SMALLINT     NOT NULL,
        ct_rounds_won     SMALLINT     NOT NULL,
        ct_rounds_lost    SMALLINT     NOT NULL,
        t_rounds_won      SMALLINT     NOT NULL,
        t_rounds_lost     SMALLINT     NOT NULL,
        ct_kills          SMALLINT     NOT NULL,
        t_kills           SMALLINT     NOT NULL,
        opening_kills     SMALLINT     NOT NULL,
        opening_deaths    SMALLINT     NOT NULL,
        trade_kills       SMALLINT     NOT NULL,
        kast_rounds       SMALLINT     NOT NULL,
        utility_damage    INTEGER      NOT NULL,
        flash_assists     SMALLINT     NOT NULL,
        enemies_flashed   SMALLINT     NOT NULL,
        clutches_won      SMALLINT     NOT NULL,
        created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
        PRIMARY KEY (demo_id, steam64_id),
        CONSTRAINT demo_matches_player_match UNIQUE (steam64_id, match_key),
        CONSTRAINT demo_matches_outcome CHECK (outcome IN ('win', 'loss', 'tie')),
        CONSTRAINT demo_matches_data_source CHECK (data_source IN ('matchmaking', 'faceit', 'other'))
      )
    `);
    // GET /players/:steam64Id/demos: newest first.
    await queryRunner.query(`CREATE INDEX demo_matches_player_played ON demo_matches (steam64_id, played_at DESC)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE demo_matches`);
    await queryRunner.query(`DROP TABLE registered_players`);
  }
}
