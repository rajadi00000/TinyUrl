import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { formatDate, stripProtocol } from '../../shared/lib/format';
import { CopyButton } from '../../shared/ui/CopyButton';
import { linksApi, type ShortLink } from './api';
import { ClicksChart } from './ClicksChart';
import styles from './myLinks.module.css';

export default function MyLinksPage() {
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'idle' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (after?: string) => {
    setState('loading');
    try {
      const page = await linksApi.listMine(after);
      setLinks((prev) => (after ? [...prev, ...page.items] : page.items));
      setCursor(page.nextCursor);
      setState('idle');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your links.');
      setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section>
      <h1 className="page-title">My links</h1>
      {state === 'error' && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {state !== 'loading' && links.length === 0 && state !== 'error' && (
        <p className="lede">You haven’t shortened any links while signed in yet.</p>
      )}

      <ol className={styles.list}>
        {links.map((link) => (
          <MyLinkRow key={link.code} link={link} />
        ))}
      </ol>

      {cursor && (
        <button type="button" className="btn-text" disabled={state === 'loading'} onClick={() => void load(cursor)}>
          {state === 'loading' ? 'Loading…' : 'Show more'}
        </button>
      )}
    </section>
  );
}

function MyLinkRow({ link }: { link: ShortLink }) {
  const [open, setOpen] = useState(false);
  const expired = link.expiresAt !== null && new Date(link.expiresAt) <= new Date();

  return (
    <li className={styles.row}>
      <div className={styles.main}>
        <a className={styles.short} href={link.shortUrl} target="_blank" rel="noopener noreferrer">
          {stripProtocol(link.shortUrl)}
        </a>
        <span className={styles.origin} title={link.originalUrl}>
          {link.originalUrl}
        </span>
        <span className={styles.meta}>
          {link.status === 'disabled' ? (
            <span className="badge" data-tone="danger">
              Disabled
            </span>
          ) : expired ? (
            <span className="badge" data-tone="danger">
              Expired
            </span>
          ) : null}
          Created {formatDate(link.createdAt)}
          {link.expiresAt && !expired && ` · Expires ${formatDate(link.expiresAt)}`}
        </span>
      </div>
      <span className={styles.clicks}>
        {link.clicks} {link.clicks === 1 ? 'click' : 'clicks'}
      </span>
      <div className={styles.actions}>
        <CopyButton text={link.shortUrl} className="btn-text" />
        <button type="button" className="btn-text" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide daily clicks' : 'Daily clicks'}
        </button>
      </div>
      {open && <ClicksChart code={link.code} />}
    </li>
  );
}
