import { Module } from '@nestjs/common';
import { AuthModule } from 'auth';
import { UsersModule } from '../users/users.module.js';
import { IdentityController } from './identity.controller.js';

@Module({
  // AuthModule exports TokenVerifier, UsersModule exports UsersService.
  imports: [AuthModule, UsersModule],
  controllers: [IdentityController],
})
export class IdentityModule {}
