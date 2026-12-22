import type { DailyClicksDto } from '@app/contracts';
import { useEffect, useState } from 'react';
import { formatDate } from '../../shared/lib/format';
import { linksApi } from './api';
import styles from './myLinks.module.css';

/** 30 days of clicks as bars; the total is the accessible summary. */
export function ClicksChart({ code }: { code: string }) {
  const [data, setData] = useState<DailyClicksDto | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    linksApi
      .dailyClicks(code, controller.signal)
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [code]);

  if (failed) return <p className={`hint ${styles.chartNote}`}>Daily clicks are unavailable right now.</p>;
  if (!data) return <p className={`hint ${styles.chartNote}`}>Loading daily clicks…</p>;

  const max = Math.max(1, ...data.days.map((d) => d.clicks));
  const total = data.days.reduce((sum, d) => sum + d.clicks, 0);
  const first = data.days[0];
  const last = data.days.at(-1);

  return (
    <figure className={styles.chart}>
      <div className={styles.bars} aria-hidden="true">
        {data.days.map((d) => (
          <span
            key={d.date}
            className={styles.bar}
            style={{ height: `${Math.max(4, (d.clicks / max) * 100)}%` }}
            data-empty={d.clicks === 0 || undefined}
            title={`${formatDate(d.date)}: ${d.clicks}`}
          />
        ))}
      </div>
      <figcaption className="hint">
        {total} {total === 1 ? 'click' : 'clicks'} in the last 30 days
        {first && last && ` (${formatDate(first.date)} – ${formatDate(last.date)})`}
      </figcaption>
    </figure>
  );
}
