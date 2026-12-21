import { formatDate, stripProtocol } from '../../shared/lib/format';
import { CopyButton } from '../../shared/ui/CopyButton';
import type { ShortLink } from './api';
import styles from './links.module.css';

export function LinkTicket({ link }: { link: ShortLink }) {
  return (
    <article className={styles.ticket}>
      <div className={styles.ticketMain}>
        <p className="eyebrow">Your short link</p>
        <a className={styles.ticketCode} href={link.shortUrl} target="_blank" rel="noopener noreferrer">
          {stripProtocol(link.shortUrl)}
        </a>
        <p className={styles.ticketOrigin} title={link.originalUrl}>
          Goes to {link.originalUrl}
        </p>
      </div>
      <div className={styles.ticketStub}>
        <CopyButton text={link.shortUrl} label="Copy link" className={styles.stubButton} />
        <p className={styles.ticketMeta}>{link.expiresAt ? `Expires ${formatDate(link.expiresAt)}` : 'Never expires'}</p>
      </div>
    </article>
  );
}
