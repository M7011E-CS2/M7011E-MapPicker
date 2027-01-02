import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Maps to `removed_members` (migration CreateFriends): remembers when a member was removed, so an
 * older player.profile_updated that arrives late can't bring them back. No name or Steam64 ID.
 */
@Entity('removed_members')
export class RemovedMember {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId: string;

  /** occurredAt of the event that removed them. */
  @Column({ name: 'removed_at', type: 'timestamptz' })
  removedAt: Date;
}
