import { Module } from '@nestjs/common';
import { LeetifyModule } from '../leetify/leetify.module.js';
import { ImportRequestedListener } from './import-requested.listener.js';

/** The import flow: import.requested → Leetify (cached) → profile.imported + matches.imported. */
@Module({
  imports: [LeetifyModule],
  providers: [ImportRequestedListener],
})
export class ImportModule {}
