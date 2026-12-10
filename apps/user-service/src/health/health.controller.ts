import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from 'auth';

/**
 * Liveness/readiness endpoint used by Kubernetes probes.
 * Public by design (AGENTS.md: only /health and /metrics are unauthenticated).
 */
@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  // TODO: GET /health
}
