import type { DataSource } from 'typeorm';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  const dataSource = { query: vi.fn() };
  const controller = new HealthController(dataSource as unknown as DataSource);

  it('returns ok with the database up', async () => {
    dataSource.query.mockResolvedValue([{ '?column?': 1 }]);
    await expect(controller.check()).resolves.toEqual({ status: 'ok', database: 'up' });
  });

  it('still returns ok when the database is down (restarting the pod would not help)', async () => {
    dataSource.query.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(controller.check()).resolves.toEqual({ status: 'ok', database: 'down' });
  });
});
