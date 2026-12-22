import { LINK_URL_MAX_LENGTH as MAX_URL_LENGTH } from '@app/contracts';
import { InvalidUrlError } from './errors.js';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const HAS_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;

/**
 * Validates and canonicalises a user-supplied destination URL.
 * Bare hosts like "example.com/page" are assumed to be https.
 */
export function normalizeTargetUrl(raw: string, blockedHosts: readonly string[] = []): URL {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new InvalidUrlError('Enter a link to shorten.');
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    throw new InvalidUrlError(`Links can be at most ${MAX_URL_LENGTH} characters long.`);
  }

  let url: URL;
  try {
    url = new URL(HAS_SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new InvalidUrlError('That is not a valid link. Check it and try again.');
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new InvalidUrlError('Only http and https links can be shortened.');
  }
  if (url.username || url.password) {
    throw new InvalidUrlError('Links that contain a username or password cannot be shortened.');
  }

  const host = url.hostname.toLowerCase();
  if (!host.includes('.') && !host.startsWith('[')) {
    throw new InvalidUrlError('Enter a full link, like example.com/page.');
  }
  if (blockedHosts.includes(host)) {
    throw new InvalidUrlError('Links to this site cannot be shortened again.');
  }

  return url;
}
