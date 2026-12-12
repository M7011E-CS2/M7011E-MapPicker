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
   * The player's Steam64 ID, from the custom `steam64_id` claim (user-service puts it in the
   * token). null until the user has linked a Steam ID, or if the claim is not a valid Steam64 ID.
   */
  steam64Id: string | null;
}
