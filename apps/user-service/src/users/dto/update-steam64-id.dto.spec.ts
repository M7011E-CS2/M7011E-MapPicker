import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateSteam64IdDto } from './update-steam64-id.dto.js';

/** The ValidationPipe runs these same checks; a failure becomes a 400. */
describe('UpdateSteam64IdDto', () => {
  const errorsFor = (body: unknown) => validate(plainToInstance(UpdateSteam64IdDto, body));

  it('accepts a valid Steam64 ID', async () => {
    expect(await errorsFor({ steam64Id: '76561198000000000' })).toHaveLength(0);
  });

  it.each([
    ['missing', {}],
    ['too short', { steam64Id: '7656119800000000' }],
    ['wrong prefix', { steam64Id: '12345678901234567' }],
    ['a number instead of a string', { steam64Id: 76561198000000000 }],
    ['SQL in the value', { steam64Id: "7656119' OR 1=1--" }],
  ])('rejects %s', async (_, body) => {
    expect(await errorsFor(body)).not.toHaveLength(0);
  });
});
