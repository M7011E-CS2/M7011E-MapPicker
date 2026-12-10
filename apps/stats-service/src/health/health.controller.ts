import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { Public } from 'auth';
import { DataSource } from 'typeorm';

/**
 * Liveness/readiness endpoint used by Kubernetes probes.
 * Public by design (AGENTS.md: only /health and /metrics are unauthenticated).
 *
 * Always 200: the chart uses this path for both probes, and a liveness failure restarts the
 * pod, which would not fix a Postgres outage. The database field shows the state for debugging.
 */
@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'The service is running', schema: { example: { status: 'ok', database: 'up' } } })
  async check(): Promise<{ status: string; database: 'up' | 'down' }> {
    return { status: 'ok', database: (await this.databaseIsUp()) ? 'up' : 'down' };
  }

  private async databaseIsUp(): Promise<boolean> {
    try {
      await this.dataSource.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
