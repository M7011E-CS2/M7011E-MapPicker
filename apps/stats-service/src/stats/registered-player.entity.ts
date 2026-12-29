import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Maps to `registered_players` (migration AddDemoMatches): whether a Steam64 ID is linked to an
 * account with consent. Decides whose stats from a demo are stored. Kept up to date by the
 * player.linked and player.unlinked events; user-service is never asked.
 */
@Entity('registered_players')
export class RegisteredPlayer {
  @PrimaryColumn({ name: 'steam64_id', type: 'varchar', length: 17 })
  steam64Id: string;

  /** false = unlinked. The row stays, so a late, older player.linked is recognised as old. */
  @Column({ type: 'boolean' })
  registered: boolean;

  /** occurredAt of the event that set this state. Only a newer event may change it. */
  @Column({ name: 'changed_at', type: 'timestamptz' })
  changedAt: Date;
}
