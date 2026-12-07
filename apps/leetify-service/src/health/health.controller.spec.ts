import { Test, TestingModule } from '@nestjs/testing';
import { CacheService } from '../cache/cache.service.js';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  let controller: HealthController;
  const cache = { isHealthy: vi.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: CacheService, useValue: cache }],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('returns ok with redis up', async () => {
    cache.isHealthy.mockResolvedValue(true);
    await expect(controller.check()).resolves.toEqual({ status: 'ok', redis: 'up' });
  });

  it('still returns ok when redis is down (it is only a cache)', async () => {
    cache.isHealthy.mockResolvedValue(false);
    await expect(controller.check()).resolves.toEqual({ status: 'ok', redis: 'down' });
  });
});
