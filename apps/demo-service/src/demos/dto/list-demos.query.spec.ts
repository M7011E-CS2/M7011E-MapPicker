import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListDemosQueryDto } from './list-demos.query.js';

describe('ListDemosQueryDto', () => {
  it('defaults limit to 20', async () => {
    const query = plainToInstance(ListDemosQueryDto, {});
    expect(await validate(query)).toEqual([]);
    expect(query.limit).toBe(20);
  });

  it('turns the query string "50" into 50', async () => {
    const query = plainToInstance(ListDemosQueryDto, { limit: '50' });
    expect(await validate(query)).toEqual([]);
    expect(query.limit).toBe(50);
  });

  it.each(['0', '101', '1.5', 'abc'])('rejects limit=%s', async (limit) => {
    const errors = await validate(plainToInstance(ListDemosQueryDto, { limit }));
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('limit');
  });
});
