import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompetitiveRank } from './competitive-rank.entity.js';
import { DemoMatch } from './demo-match.entity.js';
import { PlayerMatch } from './player-match.entity.js';
import { PlayerProfile } from './player-profile.entity.js';
import { ProfileSnapshot } from './profile-snapshot.entity.js';
import { StatsController } from './stats.controller.js';
import { StatsService } from './stats.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([PlayerProfile, PlayerMatch, CompetitiveRank, ProfileSnapshot, DemoMatch])],
  controllers: [StatsController],
  providers: [StatsService],
  exports: [StatsService],
})
export class StatsModule {}
