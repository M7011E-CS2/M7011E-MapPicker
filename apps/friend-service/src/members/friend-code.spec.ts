import { formatFriendCode, generateFriendCode } from './friend-code.js';

describe('friend codes', () => {
  it('are 8 characters, without 0, O, 1, I and L', () => {
    for (let i = 0; i < 1000; i++) {
      expect(generateFriendCode()).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    }
  });

  it('are shown with a dash in the middle', () => {
    expect(formatFriendCode('7K4Q92XD')).toBe('7K4Q-92XD');
  });
});
