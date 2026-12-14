import { Test, TestingModule } from '@nestjs/testing';
import { PlayerStatsStore } from '../player-stats/player-stats.store.js';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  let controller: HealthController;
  const stats = { isHealthy: vi.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: PlayerStatsStore, useValue: stats }],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('returns ok with redis up', async () => {
    stats.isHealthy.mockResolvedValue(true);
    await expect(controller.check()).resolves.toEqual({ status: 'ok', redis: 'up' });
  });

  it('still returns ok when redis is down', async () => {
    stats.isHealthy.mockResolvedValue(false);
    await expect(controller.check()).resolves.toEqual({ status: 'ok', redis: 'down' });
  });
});
