import type { Logger } from '../../../../core/observability/logger.js';
import type { SafetyVerdict, UrlSafetyChecker } from '../../application/ports.js';

const SAFE: SafetyVerdict = { safe: true };

/** Rejects listed domains and all their subdomains. */
export class DomainBlocklistChecker implements UrlSafetyChecker {
  private readonly domains: Set<string>;

  constructor(domains: readonly string[]) {
    this.domains = new Set(domains.map((d) => d.toLowerCase().replace(/^\.+|\.+$/g, '')));
  }

  async check(url: URL): Promise<SafetyVerdict> {
    const labels = url.hostname.toLowerCase().split('.');
    for (let i = 0; i < labels.length - 1; i++) {
      if (this.domains.has(labels.slice(i).join('.'))) return { safe: false, reason: 'blocklisted-domain' };
    }
    return SAFE;
  }
}

const SAFE_BROWSING_URL = 'https://safebrowsing.googleapis.com/v4/threatMatches:find';

/**
 * Google Safe Browsing Lookup API. Fails open: if Google is unreachable the link is allowed and the
 * failure logged, so an outage there can't stop all link creation. Reports + admin disable are the backstop.
 */
export class GoogleSafeBrowsingChecker implements UrlSafetyChecker {
  constructor(
    private readonly apiKey: string,
    private readonly logger: Logger,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async check(url: URL): Promise<SafetyVerdict> {
    try {
      const res = await this.fetchFn(`${SAFE_BROWSING_URL}?key=${encodeURIComponent(this.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(3_000),
        body: JSON.stringify({
          client: { clientId: 'tinyurl', clientVersion: '1.0.0' },
          threatInfo: {
            threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'],
            platformTypes: ['ANY_PLATFORM'],
            threatEntryTypes: ['URL'],
            threatEntries: [{ url: url.toString() }],
          },
        }),
      });
      if (!res.ok) throw new Error(`Safe Browsing responded ${res.status}`);
      const body = (await res.json()) as { matches?: { threatType?: string }[] };
      const match = body.matches?.[0];
      return match ? { safe: false, reason: match.threatType ?? 'flagged' } : SAFE;
    } catch (err) {
      this.logger.warn({ err }, 'safe browsing check failed; allowing link');
      return SAFE;
    }
  }
}

/** Runs checkers in order; the first "unsafe" verdict wins. */
export class CompositeSafetyChecker implements UrlSafetyChecker {
  constructor(private readonly checkers: readonly UrlSafetyChecker[]) {}

  async check(url: URL): Promise<SafetyVerdict> {
    for (const checker of this.checkers) {
      const verdict = await checker.check(url);
      if (!verdict.safe) return verdict;
    }
    return SAFE;
  }
}
