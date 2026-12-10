import { UsersController } from './users.controller.js';
import type { UsersService } from './users.service.js';

describe('UsersController', () => {
  let controller: UsersController;

  beforeEach(() => {
    const usersService = {} as UsersService;
    controller = new UsersController(usersService);
  });

  it('is defined', () => {
    expect(controller).toBeDefined();
  });

  // TODO: tests per endpoint (incl. failure tests: 400, 401, 404)
});
