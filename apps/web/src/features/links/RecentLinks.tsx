import { useEffect, useState } from 'react';
import { stripProtocol } from '../../shared/lib/format';
import { CopyButton } from '../../shared/ui/CopyButton';
import { linksApi } from './api';
import styles from './links.module.css';
import type { HistoryEntry } from './useLinkHistory';

interface RecentLinksProps {
  entries: HistoryEntry[];
  onClear(): void;
}

export function RecentLinks({ entries, onClear }: RecentLinksProps) {
  return (
    <section className={styles.history} aria-labelledby="recent-links-title">
      <div className={styles.historyHead}>
        <h2 id="recent-links-title" className="eyebrow">
          Recent links
        </h2>
        {entries.length > 0 && (
          <button type="button" className="btn-text" onClick={onClear}>
            Clear list
          </button>
        )}
      </div>
      {entries.length === 0 ? (
        <p className={styles.historyEmpty}>Links you shorten appear here. They’re saved only in this browser.</p>
      ) : (
        <ol className={styles.historyList}>
          {entries.map((entry) => (
            <RecentLinkRow key={entry.code} entry={entry} />
          ))}
        </ol>
      )}
    </section>
  );
}

type ClickState = { kind: 'loading' } | { kind: 'count'; clicks: number } | { kind: 'expired' } | { kind: 'unavailable' };

function RecentLinkRow({ entry }: { entry: HistoryEntry }) {
  const [state, setState] = useState<ClickState>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    linksApi
      .get(entry.code, controller.signal)
      .then((link) => {
        const expired = link.expiresAt !== null && new Date(link.expiresAt) <= new Date();
        setState(expired ? { kind: 'expired' } : { kind: 'count', clicks: link.clicks });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: 'unavailable' });
      });
    return () => controller.abort();
  }, [entry.code]);

  return (
    <li className={styles.historyItem}>
      <div>
        <a className={styles.historyShort} href={entry.shortUrl} target="_blank" rel="noopener noreferrer">
          {stripProtocol(entry.shortUrl)}
        </a>
        <span className={styles.historyOrigin} title={entry.originalUrl}>
          {entry.originalUrl}
        </span>
      </div>
      <span className={styles.historyClicks} data-state={state.kind}>
        {clickLabel(state)}
      </span>
      <CopyButton text={entry.shortUrl} className="btn-text" />
    </li>
  );
}

function clickLabel(state: ClickState): string {
  switch (state.kind) {
    case 'loading':
      return '…';
    case 'count':
      return `${state.clicks} ${state.clicks === 1 ? 'click' : 'clicks'}`;
    case 'expired':
      return 'Expired';
    case 'unavailable':
      return 'Unavailable';
  }
}
