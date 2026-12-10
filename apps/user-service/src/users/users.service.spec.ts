import { UsersService } from './users.service.js';

describe('UsersService', () => {
  let service: UsersService;

  beforeEach(() => {
    service = new UsersService();
  });

  it('is defined', () => {
    expect(service).toBeDefined();
  });

  // TODO: tests for business logic (mock the repository)
});
