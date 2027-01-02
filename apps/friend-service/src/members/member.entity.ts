import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * Maps to `members` (migration CreateFriends): a user with a display name and a Steam64 ID.
 * Both are copies. user-service owns them and sends player.profile_updated when they change.
 */
@Entity('members')
export class Member {
  /** Keycloak `sub`. */
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'steam64_id', type: 'varchar', length: 17, unique: true })
  steam64Id: string;

  /** Chosen by the user, not unique. */
  @Column({ name: 'display_name', type: 'varchar', length: 24 })
  displayName: string;

  /** 8 characters, stored without the dash. Owned by this service. */
  @Column({ name: 'friend_code', type: 'varchar', length: 8, unique: true })
  friendCode: string;

  /** true = may be suggested to people they have played with. Off until the user turns it on. */
  @Column({ type: 'boolean', default: false })
  discoverable: boolean;

  /** occurredAt of the event the copy comes from. Only a newer event may change it. */
  @Column({ name: 'profile_changed_at', type: 'timestamptz' })
  profileChangedAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
