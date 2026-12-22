import { useEffect, useRef } from 'react';

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** True when the "I am human" check (Cloudflare Turnstile) is configured for this build. */
export const humanCheckEnabled = Boolean(SITE_KEY);

interface Turnstile {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let script: Promise<void> | undefined;
function loadScript(): Promise<void> {
  script ??= new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = SCRIPT_URL;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      script = undefined;
      reject(new Error('Failed to load the human check.'));
    };
    document.head.append(el);
  });
  return script;
}

interface HumanCheckProps {
  /** Called with a single-use token, or null when it expires or fails. Must be stable. */
  onToken(token: string | null): void;
  /** Change to render a fresh widget (tokens can only be used once). */
  resetKey?: unknown;
}

export function HumanCheck({ onToken, resetKey }: HumanCheckProps) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!SITE_KEY) return;
    let widgetId: string | undefined;
    let cancelled = false;
    onToken(null);

    loadScript()
      .then(() => {
        if (cancelled || !container.current || !window.turnstile) return;
        widgetId = window.turnstile.render(container.current, {
          sitekey: SITE_KEY,
          callback: (token: string) => onToken(token),
          'expired-callback': () => onToken(null),
          'error-callback': () => onToken(null),
        });
      })
      .catch(() => onToken(null));

    return () => {
      cancelled = true;
      if (widgetId) window.turnstile?.remove(widgetId);
    };
  }, [onToken, resetKey]);

  return SITE_KEY ? <div ref={container} className="human-check" /> : null;
}
