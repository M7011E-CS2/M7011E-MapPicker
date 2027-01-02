import { ConflictException, HttpStatus } from '@nestjs/common';

/** Why a request got a 409 (docs/api/friend-service.md). The frontend turns each code into a sentence. */
export type ConflictCode =
  | 'NOT_A_MEMBER'
  | 'OWN_CODE'
  | 'ALREADY_FRIENDS'
  | 'ALREADY_SENT'
  | 'TOO_MANY_REQUESTS_SENT';

/** A 409 with a `code` in the body, next to Nest's usual fields. */
export class CodedConflictException extends ConflictException {
  constructor(code: ConflictCode, message: string) {
    super({ statusCode: HttpStatus.CONFLICT, error: 'Conflict', code, message });
  }
}
