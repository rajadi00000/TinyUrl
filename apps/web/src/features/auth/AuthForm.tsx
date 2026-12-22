import { PASSWORD_MIN_LENGTH, type SessionDto } from '@app/contracts';
import { useCallback, useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../shared/api/client';
import { safeNextPath } from '../../shared/session/RequireSession';
import { useSession } from '../../shared/session/SessionProvider';
import { HumanCheck, humanCheckEnabled } from '../../shared/ui/HumanCheck';
import { authApi } from './api';

interface AuthFormProps {
  mode: 'sign-in' | 'sign-up';
}

const COPY = {
  'sign-in': {
    title: 'Sign in',
    action: 'Sign in',
    busy: 'Signing in…',
    switchText: 'New here?',
    switchLink: 'Create an account',
    switchTo: '/sign-up',
  },
  'sign-up': {
    title: 'Create an account',
    action: 'Create account',
    busy: 'Creating account…',
    switchText: 'Already have an account?',
    switchLink: 'Sign in',
    switchTo: '/sign-in',
  },
} as const;

export function AuthForm({ mode }: AuthFormProps) {
  const id = useId();
  const copy = COPY[mode];
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { setUser } = useSession();
  const needsHumanCheck = mode === 'sign-up' && humanCheckEnabled;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [checkKey, setCheckKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handleToken = useCallback((token: string | null) => setCaptchaToken(token), []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    if (mode === 'sign-up' && password.length < PASSWORD_MIN_LENGTH) {
      setError(`Use at least ${PASSWORD_MIN_LENGTH} characters for your password.`);
      return;
    }
    if (needsHumanCheck && !captchaToken) {
      setError('Complete the \u201cI am human\u201d check first.');
      return;
    }

    setBusy(true);
    try {
      const session: SessionDto =
        mode === 'sign-in'
          ? await authApi.signIn({ email: email.trim(), password })
          : await authApi.signUp({ email: email.trim(), password, captchaToken: captchaToken ?? undefined });
      setUser(session.user);
      navigate(safeNextPath(params.get('next')), { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      if (needsHumanCheck) setCheckKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1 className="page-title">{copy.title}</h1>
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        <div>
          <label className="field-label" htmlFor={`${id}-email`}>
            Email
          </label>
          <input
            id={`${id}-email`}
            className="text-input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-password`}>
            Password
          </label>
          <input
            id={`${id}-password`}
            className="text-input"
            type="password"
            autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
            minLength={mode === 'sign-up' ? PASSWORD_MIN_LENGTH : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby={mode === 'sign-up' ? `${id}-password-hint` : undefined}
          />
          {mode === 'sign-up' && (
            <p id={`${id}-password-hint`} className="hint">
              At least {PASSWORD_MIN_LENGTH} characters.
            </p>
          )}
        </div>

        {needsHumanCheck && <HumanCheck onToken={handleToken} resetKey={checkKey} />}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? copy.busy : copy.action}
          </button>
          <span className="hint">
            {copy.switchText}{' '}
            <Link to={{ pathname: copy.switchTo, search: params.toString() ? `?${params}` : '' }}>{copy.switchLink}</Link>
          </span>
        </div>
      </form>
    </section>
  );
}
