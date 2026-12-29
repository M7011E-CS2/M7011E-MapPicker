import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { DemoJobService } from './demo-job.service.js';
import { DemoUploadedListener } from './demo-uploaded.listener.js';
import { ParseRunner } from './parse-runner.js';

/** demo.uploaded → download, check, parse → demo.parsed / demo.failed. */
@Module({
  imports: [StorageModule],
  providers: [DemoUploadedListener, DemoJobService, ParseRunner],
})
export class ParsingModule {}
