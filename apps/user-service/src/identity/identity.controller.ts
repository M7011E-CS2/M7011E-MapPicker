import { Controller, Get, Headers, Res } from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { bearerToken, Public, TokenVerifier } from 'auth';
import type { Response } from 'express';
import { UsersService } from '../users/users.service.js';

/**
 * Called by the gateway (Traefik forwardAuth), not by the frontend: "which Steam64 ID belongs to
 * this token?". Traefik copies X-Steam64-Id from the answer onto the request it forwards to
 * services using AuthModule.forRoot({ gatewayIdentity: true }).
 *
 * Always 200, also without a valid token: Traefik treats anything else as "deny", and requiring a
 * login is the job of each service's own guard. No header = no Steam64 ID to pass on.
 * A database error is thrown (500), so Traefik denies the request instead of guessing.
 *
 * It only ever reveals the Steam64 ID of the token's own user. Never log the token or the ID.
 */
@Controller('internal')
export class IdentityController {
  constructor(
    private readonly verifier: TokenVerifier,
    private readonly users: UsersService,
  ) {}

  @Get('identity')
  @Public() // the global guard would answer 401 without a token
  @ApiExcludeEndpoint()
  async getIdentity(
    @Headers('authorization') authorization: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    // The answer depends on the token and on the current consent, so it must never be cached.
    res.setHeader('Cache-Control', 'no-store');

    const token = bearerToken(authorization);
    const payload = token ? await this.verifier.verify(token) : null;
    if (!payload?.sub) return;

    const steam64Id = await this.users.findSteam64Id(payload.sub);
    if (steam64Id) res.setHeader('X-Steam64-Id', steam64Id);
  }
}
