import type { UserRole } from '@app/contracts';
import { DomainError } from '../../../core/errors.js';

export interface User {
  readonly id: string;
  readonly email: string;
  readonly role: UserRole;
  readonly passwordHash: string;
  readonly createdAt: Date;
}

export class EmailTakenError extends DomainError {
  readonly code = 'EMAIL_TAKEN';
  readonly kind = 'conflict';

  constructor() {
    super('An account with this email already exists. Sign in instead.');
  }
}

export class InvalidCredentialsError extends DomainError {
  readonly code = 'INVALID_CREDENTIALS';
  readonly kind = 'unauthorized';

  constructor() {
    super('Email or password is incorrect.');
  }
}
