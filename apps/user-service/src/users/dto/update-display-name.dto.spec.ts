import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { UpdateDisplayNameDto } from './update-display-name.dto.js';

/** Goes through the same ValidationPipe as in main.ts, to test the value the controller receives. */
describe('UpdateDisplayNameDto', () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });
  const parse = (body: unknown) => pipe.transform(body, { type: 'body', metatype: UpdateDisplayNameDto });

  it.each([
    ['2 characters', 'Bo'],
    ['24 characters', 'a'.repeat(24)],
    ['24 characters that are 2 UTF-16 units each', '𠀀'.repeat(24)],
    ['digits', '1337'],
    ['separators between', 'xX_the-real. Bo_Xx'],
    ['Swedish', 'Åsa Öberg'],
    ['Cyrillic', 'Иван'],
    ['Chinese', '玩家'],
    ['Hindi, with vowel signs', 'हिन्दी'],
    ['Arabic digits', '٣٤'],
  ])('accepts %s', async (_, displayName) => {
    expect(await parse({ displayName })).toEqual({ displayName });
  });

  it('trims', async () => {
    expect(await parse({ displayName: '  Rasmus \n' })).toEqual({ displayName: 'Rasmus' });
  });

  it('normalises to NFC', async () => {
    expect(await parse({ displayName: 'Rene\u0301' })).toEqual({ displayName: 'Ren\u00e9' });
  });

  it.each([
    ['missing', {}],
    ['null', { displayName: null }],
    ['a number', { displayName: 1337 }],
    ['an array', { displayName: ['Rasmus'] }],
    ['empty', { displayName: '' }],
    ['only spaces', { displayName: '     ' }],
    ['1 character', { displayName: 'a' }],
    ['1 character after trimming', { displayName: ' a ' }],
    ['1 character after NFC', { displayName: 'e\u0301' }],
    ['25 characters', { displayName: 'a'.repeat(25) }],
    ['a separator first', { displayName: '_Rasmus' }],
    ['a separator last', { displayName: 'Rasmus.' }],
    ['only separators', { displayName: '---' }],
    ['HTML', { displayName: '<b>Bo</b>' }],
    ['an emoji', { displayName: 'Bo 😀' }],
    ['a line break inside', { displayName: 'Ras\nmus' }],
    ['a zero-width space', { displayName: 'Ras\u200Bmus' }],
    ['text direction override', { displayName: 'Ras\u202Emus' }],
    ['invisible letters', { displayName: '\u3164\u3164' }],
    ['a stack of marks', { displayName: `Bo${'\u0335'.repeat(10)}` }],
    ['an unknown field', { displayName: 'Rasmus', steam64Id: '76561198000000000' }],
  ])('rejects %s with 400', async (_, body) => {
    await expect(parse(body)).rejects.toThrow(BadRequestException);
  });
});
