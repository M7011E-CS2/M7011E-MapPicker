import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { PlayerStatsStore } from '../player-stats/player-stats.store.js';

/**
 * Liveness/readiness endpoint used by Kubernetes probes.
 * Public by design (AGENTS.md: only /health and /metrics are unauthenticated).
 *
 * Always 200: if Redis is down, restarting this pod would not bring it back, and the
 * pod reconnects by itself. The redis field shows the state for debugging.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly stats: PlayerStatsStore) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async check(): Promise<{ status: string; redis: 'up' | 'down' }> {
    return { status: 'ok', redis: (await this.stats.isHealthy()) ? 'up' : 'down' };
  }
}
