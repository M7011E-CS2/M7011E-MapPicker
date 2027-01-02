import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length, Matches } from 'class-validator';

/**
 * Starts and ends with a letter or digit; space, _ - and . are allowed between them.
 *   \p{L} = a letter and \p{Nd} = a digit, in any language.
 *   \p{M} = a sign written on the letter before it. Hindi and Thai, for example, need them. At most 3
 *           in a row, so nobody can stack marks until the name covers the text around it.
 *   (?!.*\p{DI}) = no invisible characters. Unicode counts a few of them as letters, and a name
 *           made of those would look empty.
 */
const DISPLAY_NAME = /^(?!.*\p{DI})[\p{L}\p{Nd}]\p{M}{0,3}(?:[ _.-]*[\p{L}\p{Nd}]\p{M}{0,3})*$/u;

/** Body of PUT /users/me/display-name. */
export class UpdateDisplayNameDto {
  @ApiProperty({
    example: 'Rasmus',
    minLength: 2,
    maxLength: 24,
    description: 'Letters and digits from any language, with space, _, - and . between them',
  })
  // Runs before the checks below. NFC: "é" can be stored as one character or as "e" + an accent.
  // They look the same, so we always store the first form.
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().normalize('NFC') : value))
  @IsString()
  @Length(2, 24)
  @Matches(DISPLAY_NAME, {
    message: 'displayName may only have letters and digits, with space, _, - and . between them',
  })
  displayName: string;
}
