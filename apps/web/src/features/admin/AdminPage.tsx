import type { LinkDto, LinkReportDto, LinkStatus } from '@app/contracts';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { ApiError } from '../../shared/api/client';
import { formatDate, stripProtocol } from '../../shared/lib/format';
import { adminApi } from './api';
import styles from './admin.module.css';

const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Try again.');

export default function AdminPage() {
  return (
    <section>
      <h1 className="page-title">Moderation</h1>
      <p className="lede">Review reported links and disable the ones that break the rules.</p>
      <LinkLookup />
      <ReportQueue />
    </section>
  );
}

function ReportQueue() {
  const [reports, setReports] = useState<LinkReportDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (after?: string) => {
    setLoading(true);
    try {
      const page = await adminApi.openReports(after);
      setReports((prev) => (after ? [...prev, ...page.items] : page.items));
      setCursor(page.nextCursor);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A decision resolves every open report for that link.
  const resolved = (code: string) => setReports((prev) => prev.filter((r) => r.link.code !== code));

  return (
    <div className={styles.section}>
      <h2 className="eyebrow">Open reports</h2>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!loading && !error && reports.length === 0 && <p className="hint">No open reports.</p>}
      <ol className={styles.list}>
        {reports.map((report) => (
          <li key={report.id} className={styles.item}>
            <LinkSummary link={report.link} />
            <p className={styles.report}>
              <span className="badge" data-tone="danger">
                {report.reason}
              </span>{' '}
              Reported {formatDate(report.createdAt)}
              {report.details && <span className={styles.details}>“{report.details}”</span>}
            </p>
            <StatusActions link={report.link} onChange={() => resolved(report.link.code)} keepLabel="Dismiss report" />
          </li>
        ))}
      </ol>
      {cursor && (
        <button type="button" className="btn-text" disabled={loading} onClick={() => void load(cursor)}>
          Show more
        </button>
      )}
    </div>
  );
}

function LinkLookup() {
  const id = useId();
  const [code, setCode] = useState('');
  const [link, setLink] = useState<LinkDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLink(null);
    const value = code.trim().replace(/\/+$/, '');
    const lookup = value.slice(value.lastIndexOf('/') + 1);
    if (!lookup) return;
    try {
      setLink(await adminApi.getLink(lookup));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className={styles.section}>
      <h2 className="eyebrow">Look up a link</h2>
      <form className={styles.lookup} onSubmit={handleSubmit}>
        <label className="visually-hidden" htmlFor={`${id}-code`}>
          Short link or code
        </label>
        <input
          id={`${id}-code`}
          className="text-input"
          placeholder="abc1234"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button type="submit" className="btn-primary">
          Look up
        </button>
      </form>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {link && (
        <div className={styles.item}>
          <LinkSummary link={link} />
          <StatusActions link={link} onChange={setLink} keepLabel="Enable link" />
        </div>
      )}
    </div>
  );
}

function LinkSummary({ link }: { link: LinkDto }) {
  return (
    <div className={styles.summary}>
      <a className={styles.short} href={link.shortUrl} target="_blank" rel="noopener noreferrer">
        {stripProtocol(link.shortUrl)}
      </a>
      {link.status === 'disabled' && (
        <span className="badge" data-tone="danger">
          Disabled
        </span>
      )}
      <span className={styles.target} title={link.originalUrl}>
        → {link.originalUrl}
      </span>
      <span className="hint">
        {link.clicks} clicks · created {formatDate(link.createdAt)}
      </span>
    </div>
  );
}

interface StatusActionsProps {
  link: LinkDto;
  onChange(link: LinkDto): void;
  keepLabel: string;
}

function StatusActions({ link, onChange, keepLabel }: StatusActionsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function update(status: LinkStatus) {
    setBusy(true);
    setError(null);
    try {
      onChange(await adminApi.setStatus(link.code, status, status === 'disabled' ? 'moderation' : undefined));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="actions">
      {link.status === 'active' ? (
        <button type="button" className="btn-danger" disabled={busy} onClick={() => void update('disabled')}>
          Disable link
        </button>
      ) : null}
      <button type="button" className="btn-text" disabled={busy} onClick={() => void update('active')}>
        {link.status === 'active' ? keepLabel : 'Enable link'}
      </button>
      {error && (
        <span className="form-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
