import { Controller, Get, ServiceUnavailableException, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse } from '@nestjs/swagger';
import {
  HealthCheckService,
  MemoryHealthIndicator,
  SequelizeHealthIndicator,
} from '@nestjs/terminus';
import { Public } from 'src/shared/decorators/authorization.decorator';

const statusSchema = (example: string) => ({
  type: 'object' as const,
  properties: { status: { type: 'string', example } },
});

@Controller({
  version: VERSION_NEUTRAL,
  path: 'health',
})
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly pg: SequelizeHealthIndicator,
    private readonly memory: MemoryHealthIndicator,
  ) {}

  // Public for load balancers and orchestrators, so it says nothing about what failed.
  @Get()
  @Public()
  @ApiOkResponse({ description: 'Up', schema: statusSchema('ok') })
  @ApiServiceUnavailableResponse({ description: 'Down', schema: statusSchema('error') })
  public async check() {
    try {
      await this.health.check([
        () => this.memory.checkHeap('memory_heap', 150 * 1024 * 1024),
        () => this.pg.pingCheck('database', { timeout: 1500 }),
      ]);
    } catch {
      throw new ServiceUnavailableException({ status: 'error' });
    }
    return { status: 'ok' };
  }
}
