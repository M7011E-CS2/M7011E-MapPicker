import { ApiProperty } from '@nestjs/swagger';

/**
 * What the user still has to do before they can use MapPick, in order:
 *   consent    → accept data processing (GDPR) before we store or import anything
 *   steam64_id → link a Steam account, so their matches can be imported
 *   done       → profile is complete
 */
export const ONBOARDING_STEPS = ['consent', 'steam64_id', 'done'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Response of GET /users/me. */
export class ProfileResponse {
  @ApiProperty({ example: '22222222-2222-4222-8222-222222222222', description: 'Keycloak sub' })
  id: string;

  @ApiProperty({ nullable: true, type: String, example: null })
  avatarUrl: string | null;

  @ApiProperty({ nullable: true, type: String, example: '76561198000000000' })
  steam64Id: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'Rasmus',
    description: 'What friends see. Chosen by the user; null until they pick one',
  })
  displayName: string | null;

  @ApiProperty({ example: true })
  consentGiven: boolean;

  @ApiProperty({ example: '2026-12-14T12:00:00.000Z' })
  createdAt: Date;

  @ApiProperty({
    enum: ONBOARDING_STEPS,
    example: 'steam64_id',
    description: "The next step the user must complete; 'done' when the profile is complete",
  })
  onboardingStep: OnboardingStep;
}
