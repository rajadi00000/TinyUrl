import { useCallback, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../shared/api/client';
import { useSession } from '../../shared/session/SessionProvider';
import { HumanCheck, humanCheckEnabled } from '../../shared/ui/HumanCheck';
import { linksApi, type ShortLink } from './api';
import styles from './links.module.css';

const SHORT_LINK_HOST = new URL(
  import.meta.env.VITE_SHORT_LINK_ORIGIN || import.meta.env.VITE_API_ORIGIN || window.location.origin,
).host;

const EXPIRY_OPTIONS = [
  { value: '', label: 'Never' },
  { value: '1', label: 'After 1 day' },
  { value: '7', label: 'After 7 days' },
  { value: '30', label: 'After 30 days' },
];

interface ShortenFormProps {
  onCreated(link: ShortLink): void;
}

export function ShortenForm({ onCreated }: ShortenFormProps) {
  const id = useId();
  const urlRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  const [alias, setAlias] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { user } = useSession();
  const needsHumanCheck = humanCheckEnabled && !user;
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [checkKey, setCheckKey] = useState(0);
  const handleToken = useCallback((token: string | null) => setCaptchaToken(token), []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError('Paste a link to shorten.');
      urlRef.current?.focus();
      return;
    }
    if (needsHumanCheck && !captchaToken) {
      setError('Complete the “I am human” check first.');
      return;
    }

    setBusy(true);
    try {
      const link = await linksApi.create({
        url: trimmedUrl,
        alias: alias.trim() || undefined,
        expiresInDays: expiresInDays ? Number(expiresInDays) : undefined,
        captchaToken: needsHumanCheck ? (captchaToken ?? undefined) : undefined,
      });
      onCreated(link);
      setUrl('');
      setAlias('');
      setExpiresInDays('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
      // Tokens are single-use.
      if (needsHumanCheck) setCheckKey((k) => k + 1);
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <label className="field-label" htmlFor={`${id}-url`}>
        Long link
      </label>
      <div className={styles.slot}>
        <input
          ref={urlRef}
          id={`${id}-url`}
          className={styles.slotInput}
          type="text"
          inputMode="url"
          autoComplete="url"
          spellCheck={false}
          placeholder="https://example.com/a/very/long/path?with=params"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Shortening…' : 'Shorten'}
        </button>
      </div>

      <details className={styles.options}>
        <summary>Options</summary>
        <div className={styles.optionsGrid}>
          <div>
            <label className="field-label" htmlFor={`${id}-alias`}>
              Custom ending <span className="optional">optional</span>
            </label>
            <div className={styles.aliasField}>
              <span className={styles.aliasPrefix} aria-hidden="true">
                {SHORT_LINK_HOST}/
              </span>
              <input
                id={`${id}-alias`}
                className={styles.aliasInput}
                type="text"
                maxLength={32}
                spellCheck={false}
                autoComplete="off"
                placeholder="spring-sale"
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                aria-describedby={`${id}-alias-hint`}
              />
            </div>
            <p id={`${id}-alias-hint`} className="hint">
              3–32 letters, numbers, “-” or “_”.
            </p>
          </div>
          <div>
            <label className="field-label" htmlFor={`${id}-expires`}>
              Expires
            </label>
            <select
              id={`${id}-expires`}
              className={styles.select}
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
            >
              {EXPIRY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </details>

      {needsHumanCheck && <HumanCheck onToken={handleToken} resetKey={checkKey} />}

      {error && (
        <p id={`${id}-error`} className="form-error" role="alert">
          {error}
        </p>
      )}

      <p className={`hint ${styles.sessionHint}`}>
        {user ? (
          <>
            Links you create are saved to <Link to="/links">My links</Link>, with daily click counts.
          </>
        ) : (
          <>
            <Link to="/sign-in">Sign in</Link> to keep your links and see daily click counts.
          </>
        )}
      </p>
    </form>
  );
}
