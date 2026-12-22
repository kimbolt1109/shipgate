/**
 * Root of every intentional error raised by ShipGate.
 * Raise deep (domain), catch only at the boundary (local server / Forge handler).
 */
export class AppError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** A person or an agent sent something ShipGate cannot work with. */
export class InvalidInputError extends AppError {
  constructor(message: string) {
    super(message, "INVALID_INPUT", 422);
  }
}

/** The caller is known, and may not do this. */
export class NotAllowedError extends AppError {
  constructor(message: string) {
    super(message, "NOT_ALLOWED", 403);
  }
}

/** The caller asked for something that does not exist, or that they may not see. */
export class NotFoundError extends AppError {
  constructor(message: string) {
    super(message, "NOT_FOUND", 404);
  }
}

/** Jira or Confluence did not answer the way ShipGate needs. */
export class SourceUnavailableError extends AppError {
  constructor(
    message: string,
    readonly sourceStatus: number | null = null,
  ) {
    super(message, "SOURCE_UNAVAILABLE", 502);
  }
}
