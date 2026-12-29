import type { AuthUser } from 'auth';
import { DemosController } from './demos.controller.js';
import type { DemosService } from './demos.service.js';

const user: AuthUser = { userId: 'b6f1c7e2-0000-4000-8000-000000000001', roles: [], steam64Id: '76561198034202275' };
const DEMO_ID = '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a';

/** The controller only forwards: the caller from the token and the validated input. */
describe('DemosController', () => {
  const service = {
    create: vi.fn().mockResolvedValue('created'),
    list: vi.fn().mockResolvedValue('list'),
    complete: vi.fn().mockResolvedValue('completed'),
    get: vi.fn().mockResolvedValue('one'),
  };
  const controller = new DemosController(service as unknown as DemosService);

  it('create passes the caller, the size and playedAt', async () => {
    const playedAt = '2026-12-20T19:30:00.000Z';
    await expect(controller.create(user, { size: 2048, playedAt })).resolves.toBe('created');
    expect(service.create).toHaveBeenCalledWith(user, 2048, playedAt);
  });

  it('list passes the caller and the limit', async () => {
    await expect(controller.list(user, { limit: 5 })).resolves.toBe('list');
    expect(service.list).toHaveBeenCalledWith(user, 5);
  });

  it('complete passes the caller and the id', async () => {
    await expect(controller.complete(user, { id: DEMO_ID })).resolves.toBe('completed');
    expect(service.complete).toHaveBeenCalledWith(user, DEMO_ID);
  });

  it('get passes the caller and the id', async () => {
    await expect(controller.get(user, { id: DEMO_ID })).resolves.toBe('one');
    expect(service.get).toHaveBeenCalledWith(user, DEMO_ID);
  });
});
