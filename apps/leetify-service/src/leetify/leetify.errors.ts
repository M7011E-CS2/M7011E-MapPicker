/**
 * Errors thrown by LeetifyClient. They are plain errors (not Nest HttpExceptions) because the
 * client is called from a RabbitMQ consumer, not only from HTTP controllers.
 */

/** Leetify answered 404: the player or match does not exist (or the profile is private). */
export class LeetifyNotFoundError extends Error {
  constructor(path: string) {
    super(`Leetify resource not found: ${path}`);
    this.name = 'LeetifyNotFoundError';
  }
}

/**
 * Leetify could not be reached, kept rate limiting us (429) or returned a server error,
 * even after retries. The caller should give up for now (e.g. nack → dead-letter queue).
 */
export class LeetifyUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LeetifyUnavailableError';
  }
}
