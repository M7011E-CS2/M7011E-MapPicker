/**
 * The caller, as read from a verified Keycloak access token.
 * Only the ID and roles: names and emails stay in Keycloak (AGENTS.md rule 9).
 */
export interface AuthUser {
  /** Keycloak `sub`. Use it as `user_id` everywhere. */
  userId: string;
  /** Keycloak realm roles (`realm_access.roles`). */
  roles: string[];
}
