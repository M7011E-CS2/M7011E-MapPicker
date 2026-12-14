import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateConsentDto } from './update-consent.dto.js';

/** The ValidationPipe runs these same checks; a failure becomes a 400. */
describe('UpdateConsentDto', () => {
  const errorsFor = (body: unknown) => validate(plainToInstance(UpdateConsentDto, body));

  it('accepts true and false', async () => {
    expect(await errorsFor({ consentGiven: true })).toHaveLength(0);
    expect(await errorsFor({ consentGiven: false })).toHaveLength(0);
  });

  it('rejects a missing value', async () => {
    expect(await errorsFor({})).not.toHaveLength(0);
  });

  it('rejects a string instead of a boolean', async () => {
    expect(await errorsFor({ consentGiven: 'true' })).not.toHaveLength(0);
  });
});
