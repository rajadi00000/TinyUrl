import { reportReasons, type ReportReason } from '@app/contracts';
import { useCallback, useId, useState, type FormEvent } from 'react';
import { ApiError } from '../../shared/api/client';
import { useSession } from '../../shared/session/SessionProvider';
import { HumanCheck, humanCheckEnabled } from '../../shared/ui/HumanCheck';
import { linksApi } from './api';

const REASON_LABELS: Record<ReportReason, string> = {
  phishing: 'Phishing or impersonation',
  malware: 'Malware or a harmful download',
  spam: 'Spam',
  other: 'Something else',
};

/** Accepts "https://host/abc1234", "host/abc1234" or "abc1234". */
export function extractCode(input: string): string {
  const trimmed = input.trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  return trimmed.slice(trimmed.lastIndexOf('/') + 1);
}

export default function ReportPage() {
  const id = useId();
  const { user } = useSession();
  const needsHumanCheck = humanCheckEnabled && !user;
  const [link, setLink] = useState('');
  const [reason, setReason] = useState<ReportReason>('phishing');
  const [details, setDetails] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [checkKey, setCheckKey] = useState(0);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const handleToken = useCallback((token: string | null) => setCaptchaToken(token), []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const code = extractCode(link);
    if (!code) {
      setError('Paste the short link you want to report.');
      return;
    }
    if (needsHumanCheck && !captchaToken) {
      setError('Complete the \u201cI am human\u201d check first.');
      return;
    }

    setStatus('sending');
    try {
      await linksApi.report(code, {
        reason,
        details: details.trim() || undefined,
        captchaToken: needsHumanCheck ? (captchaToken ?? undefined) : undefined,
      });
      setStatus('sent');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      setStatus('idle');
      if (needsHumanCheck) setCheckKey((k) => k + 1);
    }
  }

  if (status === 'sent') {
    return (
      <section>
        <h1 className="page-title">Report received.</h1>
        <p className="lede">We review reports and disable links that break the rules. Thanks for flagging it.</p>
      </section>
    );
  }

  return (
    <section>
      <h1 className="page-title">Report a link</h1>
      <p className="lede">Tell us about a short link that leads somewhere harmful.</p>

      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        <div>
          <label className="field-label" htmlFor={`${id}-link`}>
            Short link
          </label>
          <input
            id={`${id}-link`}
            className="text-input"
            type="text"
            spellCheck={false}
            placeholder={`${window.location.host}/abc1234`}
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-reason`}>
            What’s wrong with it
          </label>
          <select
            id={`${id}-reason`}
            className="text-input"
            value={reason}
            onChange={(e) => setReason(e.target.value as ReportReason)}
          >
            {reportReasons.map((r) => (
              <option key={r} value={r}>
                {REASON_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-details`}>
            Details <span className="optional">optional</span>
          </label>
          <textarea
            id={`${id}-details`}
            className="text-input"
            rows={3}
            maxLength={1000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </div>

        {needsHumanCheck && <HumanCheck onToken={handleToken} resetKey={checkKey} />}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button type="submit" className="btn-primary" disabled={status === 'sending'}>
            {status === 'sending' ? 'Sending…' : 'Send report'}
          </button>
        </div>
      </form>
    </section>
  );
}
