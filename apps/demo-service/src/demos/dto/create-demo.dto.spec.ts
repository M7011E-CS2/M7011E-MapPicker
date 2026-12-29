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

  it.each([undefined, '2026-12-20T19:30:00.000Z', '1999-01-01T00:00:00Z'])(
    'accepts playedAt %s (the service decides whether it is believable)',
    async (playedAt) => {
      expect(await errorsFor({ size: 2048, playedAt })).toEqual([]);
    },
  );

  it.each([['not a date', 'yesterday'], ['a number', 1_798_000_000_000], ['an impossible date', '2026-02-31T00:00:00Z']])(
    'rejects playedAt that is %s',
    async (_, playedAt) => {
      const errors = await errorsFor({ size: 2048, playedAt });
      expect(errors.map((e) => e.property)).toEqual(['playedAt']);
    },
  );

  it('rejects a missing size', async () => {
    const errors = await errorsFor({});
    expect(errors[0].property).toBe('size');
  });
});
