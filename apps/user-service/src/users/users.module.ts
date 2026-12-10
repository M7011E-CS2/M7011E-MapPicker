import { Module } from '@nestjs/common';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  // TODO: imports: [TypeOrmModule.forFeature([User])] once TypeORM is configured in AppModule
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
