import { InvalidAliasError } from './errors.js';

export const CODE_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;

// Top-level paths owned by the server or web app; add new web routes here.
const RESERVED_CODES = new Set([
  'api',
  'health',
  'ready',
  'metrics',
  'assets',
  'static',
  'admin',
  'account',
  'auth',
  'login',
  'logout',
  'signup',
  'sign-in',
  'sign-up',
  'sign-out',
  'register',
  'links',
  'report',
  'not-found',
  'dashboard',
  'settings',
  'tools',
  'about',
  'help',
  'privacy',
  'terms',
]);

export function isWellFormedCode(code: string): boolean {
  return CODE_PATTERN.test(code);
}

export function isReservedCode(code: string): boolean {
  return RESERVED_CODES.has(code.toLowerCase());
}

export function assertValidAlias(alias: string): void {
  if (!isWellFormedCode(alias)) {
    throw new InvalidAliasError('Custom endings must be 3–32 characters: letters, numbers, "-" or "_".');
  }
  if (isReservedCode(alias)) {
    throw new InvalidAliasError(`"${alias}" is reserved. Choose a different ending.`);
  }
}
