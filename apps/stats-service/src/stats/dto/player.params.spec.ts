import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PlayerParamsDto } from './player.params.js';

async function errorsFor(steam64Id: unknown) {
  return validate(plainToInstance(PlayerParamsDto, { steam64Id }));
}

describe('PlayerParamsDto', () => {
  it('accepts an individual-account Steam64 ID', async () => {
    expect(await errorsFor('76561198034202275')).toEqual([]);
  });

  it.each([
    ['too short', '7656119803420227'],
    ['too long', '765611980342022750'],
    ['non-digits', '7656119803420227x'],
    ['wrong prefix', '12345678901234567'],
    ['empty', ''],
  ])('rejects %s', async (_, steam64Id) => {
    const errors = await errorsFor(steam64Id);
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('steam64Id');
  });
});
