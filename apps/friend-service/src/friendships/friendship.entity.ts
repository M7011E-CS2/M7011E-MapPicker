import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

export type FriendshipStatus = 'PENDING' | 'ACCEPTED';

/**
 * Maps to `friendships` (migration CreateFriends): one row per pair of members. A request is a row
 * with status PENDING; accepting it changes the status, so there is never a second row.
 */
@Entity('friendships')
export class Friendship {
  /** The smaller of the two user ids (checked by the database). */
  @PrimaryColumn({ name: 'user_a', type: 'uuid' })
  userA: string;

  @PrimaryColumn({ name: 'user_b', type: 'uuid' })
  userB: string;

  /** Who sent the request: userA or userB. */
  @Column({ name: 'requested_by', type: 'uuid' })
  requestedBy: string;

  @Column({ type: 'varchar', length: 8 })
  status: FriendshipStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'accepted_at', type: 'timestamptz', nullable: true })
  acceptedAt: Date | null;
}
