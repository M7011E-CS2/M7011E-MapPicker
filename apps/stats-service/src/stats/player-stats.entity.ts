import { Column, Entity, PrimaryColumn } from 'typeorm';


// TODO uppdera när leetify är klart
@Entity('player_stats')
export class PlayerStats {
    @PrimaryColumn({ name: 'user_id', type: 'uuid' })
    userId: string;

    @Column({ type: 'varchar', length: 32 })
    winrate: string;
}