import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * members: the users who can have friends, with a copy of their name and Steam64 ID from user-service.
 * removed_members: when a member was removed, so a late, older event can't bring them back.
 *   Holds no name or Steam64 ID.
 * friendships: one row per pair, for requests (PENDING) and friends (ACCEPTED).
 * teammates: how many matches a member has played with another member, according to Leetify.
 *
 * ON DELETE CASCADE: deleting a member deletes everything about them (GDPR, AGENTS.md rule 10).
 */
export class CreateFriends1798894800000 implements MigrationInterface {
  name = 'CreateFriends1798894800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE members (
        user_id            UUID        PRIMARY KEY,
        steam64_id         VARCHAR(17) NOT NULL UNIQUE,
        display_name       VARCHAR(24) NOT NULL,
        friend_code        VARCHAR(8)  NOT NULL UNIQUE,
        discoverable       BOOLEAN     NOT NULL DEFAULT false,
        profile_changed_at TIMESTAMPTZ NOT NULL,
        created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE removed_members (
        user_id    UUID        PRIMARY KEY,
        removed_at TIMESTAMPTZ NOT NULL
      )
    `);
    // The smaller user id is always user_a. With the primary key, that means two people can never
    // have two rows (A-B and B-A). It also stops anyone from being friends with themselves.
    await queryRunner.query(`
      CREATE TABLE friendships (
        user_a       UUID        NOT NULL REFERENCES members (user_id) ON DELETE CASCADE,
        user_b       UUID        NOT NULL REFERENCES members (user_id) ON DELETE CASCADE,
        requested_by UUID        NOT NULL REFERENCES members (user_id) ON DELETE CASCADE,
        status       VARCHAR(8)  NOT NULL,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        accepted_at  TIMESTAMPTZ,
        PRIMARY KEY (user_a, user_b),
        CONSTRAINT friendships_ordered_pair CHECK (user_a < user_b),
        CONSTRAINT friendships_requested_by CHECK (requested_by IN (user_a, user_b)),
        CONSTRAINT friendships_status CHECK (status IN ('PENDING', 'ACCEPTED'))
      )
    `);
    // The primary key finds rows by user_a; this index finds them by user_b.
    await queryRunner.query(`CREATE INDEX friendships_user_b ON friendships (user_b)`);
    await queryRunner.query(`
      CREATE TABLE teammates (
        user_id     UUID    NOT NULL REFERENCES members (user_id) ON DELETE CASCADE,
        teammate_id UUID    NOT NULL REFERENCES members (user_id) ON DELETE CASCADE,
        matches     INTEGER NOT NULL,
        hidden      BOOLEAN NOT NULL DEFAULT false,
        PRIMARY KEY (user_id, teammate_id)
      )
    `);
    await queryRunner.query(`CREATE INDEX teammates_teammate_id ON teammates (teammate_id)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE teammates`);
    await queryRunner.query(`DROP TABLE friendships`);
    await queryRunner.query(`DROP TABLE removed_members`);
    await queryRunner.query(`DROP TABLE members`);
  }
}
