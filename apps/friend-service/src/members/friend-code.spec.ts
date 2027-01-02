import { FRIEND_CODE, formatFriendCode, generateFriendCode, normalizeFriendCode } from './friend-code.js';

describe('friend codes', () => {
  it('are 8 characters, without 0, O, 1, I and L', () => {
    for (let i = 0; i < 1000; i++) {
      expect(generateFriendCode()).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    }
  });

  it.each(['7K4Q-92XD', '7K4Q92XD', '7k4q-92xd', ' 7k4q92xd '])('%s is read as the same code', (input) => {
    expect(normalizeFriendCode(input)).toBe('7K4Q92XD');
    expect(normalizeFriendCode(input)).toMatch(FRIEND_CODE);
  });

  it('are shown with a dash in the middle', () => {
    expect(formatFriendCode('7K4Q92XD')).toBe('7K4Q-92XD');
  });
});
