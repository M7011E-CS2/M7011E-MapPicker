import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StorageModule } from '../storage/storage.module.js';
import { DemoCleanupJob } from './demo-cleanup.job.js';
import { DemoUpload } from './demo-upload.entity.js';
import { DemosController } from './demos.controller.js';
import { DemosService } from './demos.service.js';

/**
 * Demo uploads: routes, logic, the cleanup job and the demo_uploads table.
 * AmqpConnection comes from the global MessagingModule.
 */
@Module({
  imports: [TypeOrmModule.forFeature([DemoUpload]), StorageModule],
  controllers: [DemosController],
  providers: [DemosService, DemoCleanupJob],
  exports: [DemosService],
})
export class DemosModule {}
