import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

@Entity('users')
export class User {
  @PrimaryColumn('uuid')            // Keycloak `sub` = user_id (rule 9)
  id: string;

  @Column({ name: 'avatar_key', type: 'varchar', length: 255, nullable: true })
  avatarKey: string | null;

  @Column({ name: 'steam64_id', type: 'varchar', length: 17, nullable: true, unique: true })
  steam64Id: string | null;

  // Chosen by the user in MapPick, never copied from Keycloak (rule 9). Not unique.
  @Column({ name: 'display_name', type: 'varchar', length: 24, nullable: true })
  displayName: string | null;

  @Column({ name: 'consent_given', default: false }) // Used to track if the user has given consent for data processing (rule 10)
  consentGiven: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}