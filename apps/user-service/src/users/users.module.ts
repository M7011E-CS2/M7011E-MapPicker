import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OutboxModule } from '../outbox/outbox.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { User } from './user.entity.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  // StorageModule and OutboxModule export the services UsersService injects.
  imports: [TypeOrmModule.forFeature([User]), StorageModule, OutboxModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService], // used by IdentityModule
})
export class UsersModule {}
