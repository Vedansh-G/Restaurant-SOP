/**
 * Errors raised by business rules and the mock server. A real API maps these to HTTP codes:
 * Forbidden → 403, NotFound → 404, Conflict → 409, Validation → 422, Unauthenticated → 401.
 */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class UnauthenticatedError extends DomainError {
  constructor(message = 'Please sign in again.') {
    super('UNAUTHENTICATED', message);
  }
}

export class ForbiddenError extends DomainError {
  constructor(code = 'FORBIDDEN', message = 'You do not have permission to do this.') {
    super(code, message);
  }
}

/** Also used for records outside the caller's scope, so their existence isn't revealed. */
export class NotFoundError extends DomainError {
  constructor(what = 'Record') {
    super('NOT_FOUND', `${what} not found`);
  }
}

export class ConflictError extends DomainError {}

export class ValidationError extends DomainError {}
