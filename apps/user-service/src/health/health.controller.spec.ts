import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  let controller: HealthController;

  beforeEach(() => {
    controller = new HealthController();
  });

  it('is defined', () => {
    expect(controller).toBeDefined();
  });

  // TODO: tests for GET /health
});
