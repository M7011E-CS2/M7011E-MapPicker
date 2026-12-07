import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { CacheService } from '../cache/cache.service.js';

/**
 * Liveness/readiness endpoint used by Kubernetes probes.
 * Public by design (AGENTS.md: only /health and /metrics are unauthenticated).
 *
 * Always 200: Redis is only a cache and the service keeps working without it (it falls
 * back to Leetify), so a Redis outage must not make Kubernetes restart or unroute the pod.
 * The redis field shows the cache state for debugging.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly cache: CacheService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async check(): Promise<{ status: string; redis: 'up' | 'down' }> {
    return { status: 'ok', redis: (await this.cache.isHealthy()) ? 'up' : 'down' };
  }
}
