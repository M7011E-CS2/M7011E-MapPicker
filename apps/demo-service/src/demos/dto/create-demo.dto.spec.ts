import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MAX_DEMO_BYTES } from '../demo-file.js';
import { CreateDemoDto } from './create-demo.dto.js';

async function errorsFor(body: unknown) {
  return validate(plainToInstance(CreateDemoDto, body));
}

describe('CreateDemoDto', () => {
  it.each([1024, MAX_DEMO_BYTES])('accepts size %d', async (size) => {
    expect(await errorsFor({ size })).toEqual([]);
  });

  it.each([
    ['below 1 KiB', 1023],
    ['above 500 MiB', MAX_DEMO_BYTES + 1],
    ['not a whole number', 2048.5],
    ['a string (no conversion for the body)', '2048'],
    ['null', null],
  ])('rejects %s', async (_, size) => {
    const errors = await errorsFor({ size });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('size');
  });

  it('rejects a missing size', async () => {
    const errors = await errorsFor({});
    expect(errors[0].property).toBe('size');
  });
});
