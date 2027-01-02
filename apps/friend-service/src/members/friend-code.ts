import { randomInt } from 'node:crypto';

/** No 0, O, 1, I or L: they are easy to mix up when someone reads a code aloud. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 8;

/** A friend code as stored: only characters we use, no dash. */
export const FRIEND_CODE = new RegExp(`^[${ALPHABET}]{${LENGTH}}$`);

/**
 * A random friend code, as stored: 8 characters without the dash.
 * randomInt and not Math.random, whose numbers can be predicted: nobody may guess another user's code.
 */
export function generateFriendCode(): string {
  return Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

/** What a user typed → as stored. The dash and the case do not matter: 7k4q-92xd → 7K4Q92XD. */
export function normalizeFriendCode(input: string): string {
  return input.trim().toUpperCase().replaceAll('-', '');
}

/** As shown to users: 7K4Q92XD → 7K4Q-92XD. */
export function formatFriendCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
