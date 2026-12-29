import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DemoIdParams } from './demo-id.params.js';

async function errorsFor(id: unknown) {
  return validate(plainToInstance(DemoIdParams, { id }));
}

describe('DemoIdParams', () => {
  it('accepts a UUID v4', async () => {
    expect(await errorsFor('0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9a')).toEqual([]);
  });

  it.each([
    ['not a UUID', 'abc'],
    ['a UUID v1 (the service only makes v4)', 'c232ab00-9414-11ec-b3c8-9f68deced846'],
    ['a trailing character', '0b5e3c1a-7d2f-4c8e-9a61-3f4d2b1c0e9ax'],
    ['empty', ''],
    ['a path', '../x'],
  ])('rejects %s', async (_, id) => {
    const errors = await errorsFor(id);
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('id');
  });
});
