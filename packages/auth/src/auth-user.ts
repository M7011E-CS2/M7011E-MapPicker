/**
 * The caller, as read from a verified Keycloak access token.
 * Only IDs and roles: names and emails stay in Keycloak (AGENTS.md rule 9).
 */
export interface AuthUser {
  /** Keycloak `sub`. Use it as `user_id` everywhere. */
  userId: string;
  /** Keycloak realm roles (`realm_access.roles`). */
  roles: string[];
  /**
   * The player's Steam64 ID. It is not in the token: the gateway asks user-service for it and
   * passes it on in the `X-Steam64-Id` header (Traefik → user-service). Only set in services
   * using AuthModule.forRoot({ gatewayIdentity: true }); always null in the others.
   * Also null when the user has not linked a Steam ID or has not given consent.
   */
  steam64Id: string | null;
}
