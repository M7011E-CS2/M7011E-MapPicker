import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Maps to `teammates` (migration CreateFriends): how many matches `userId` has played with
 * `teammateId`, counted by Leetify. Both are members: nobody else is ever stored.
 */
@Entity('teammates')
export class Teammate {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId: string;

  @PrimaryColumn({ name: 'teammate_id', type: 'uuid' })
  teammateId: string;

  @Column({ type: 'integer' })
  matches: number;

  /** true = `userId` does not want this person suggested again. */
  @Column({ type: 'boolean', default: false })
  hidden: boolean;
}
