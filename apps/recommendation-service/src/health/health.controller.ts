import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';

/**
 * Liveness/readiness endpoint used by Kubernetes probes.
 * Public by design (AGENTS.md: only /health and /metrics are unauthenticated).
 * TODO: report the Redis state once the service connects to it.
 */
@Controller('health')
export class HealthController {
  @Get()
  @HttpCode(HttpStatus.OK)
  check(): { status: string } {
    return { status: 'ok' };
  }
}
