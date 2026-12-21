import { DomainError } from '../../../core/errors.js';

export class InvalidUrlError extends DomainError {
  readonly code = 'INVALID_URL';
  readonly kind = 'validation';
}

export class InvalidAliasError extends DomainError {
  readonly code = 'INVALID_ALIAS';
  readonly kind = 'validation';
}

export class AliasTakenError extends DomainError {
  readonly code = 'ALIAS_TAKEN';
  readonly kind = 'conflict';

  constructor(alias: string) {
    super(`The ending "${alias}" is already taken. Try a different one.`);
  }
}

export class ShortUrlNotFoundError extends DomainError {
  readonly code = 'NOT_FOUND';
  readonly kind = 'not_found';

  constructor(code: string) {
    super(`No short link exists for "${code}".`);
  }
}

export class ShortUrlExpiredError extends DomainError {
  readonly code = 'EXPIRED';
  readonly kind = 'gone';

  constructor(code: string) {
    super(`The short link "${code}" has expired.`);
  }
}
