/** Transport-agnostic error categories; the HTTP layer maps them to status codes. */
export type ErrorKind = 'validation' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'gone';

export abstract class DomainError extends Error {
  abstract readonly code: string;
  abstract readonly kind: ErrorKind;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  readonly code = 'VALIDATION_ERROR';
  readonly kind = 'validation';
}

export class UnauthorizedError extends DomainError {
  readonly code = 'UNAUTHORIZED';
  readonly kind = 'unauthorized';

  constructor(message = 'Sign in to continue.') {
    super(message);
  }
}

export class ForbiddenError extends DomainError {
  readonly code = 'FORBIDDEN';
  readonly kind = 'forbidden';

  constructor(message = 'You do not have access to this.') {
    super(message);
  }
}

export class HumanVerificationError extends DomainError {
  readonly code = 'HUMAN_VERIFICATION_FAILED';
  readonly kind = 'forbidden';

  constructor(message = 'Complete the "I am human" check and try again.') {
    super(message);
  }
}
