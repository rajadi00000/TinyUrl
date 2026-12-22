import { HumanVerificationError } from '../errors.js';
import type { Logger } from '../observability/logger.js';

/** Bot protection for anonymous, abuse-prone actions (CAPTCHA). */
export interface HumanVerifier {
  readonly enabled: boolean;
  /** @throws HumanVerificationError */
  verify(token: string | undefined, remoteIp: string | undefined): Promise<void>;
}

export const disabledHumanVerifier: HumanVerifier = {
  enabled: false,
  verify: async () => {},
};

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Cloudflare Turnstile. Fails closed: if verification can't be completed the action is refused. */
export class TurnstileVerifier implements HumanVerifier {
  readonly enabled = true;

  constructor(
    private readonly secretKey: string,
    private readonly logger: Logger,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async verify(token: string | undefined, remoteIp: string | undefined): Promise<void> {
    if (!token) throw new HumanVerificationError();

    const body = new URLSearchParams({ secret: this.secretKey, response: token });
    if (remoteIp) body.set('remoteip', remoteIp);

    let success = false;
    try {
      const res = await this.fetchFn(SITEVERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(5_000) });
      success = res.ok && ((await res.json()) as { success?: boolean }).success === true;
    } catch (err) {
      this.logger.warn({ err }, 'turnstile verification request failed');
    }
    if (!success) throw new HumanVerificationError();
  }
}
