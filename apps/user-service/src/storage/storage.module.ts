import { Module } from '@nestjs/common';
import { StorageService } from './storage.service.js';

/** Object storage (S3/RustFS). Import this module to inject StorageService. */
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
