import type { UserRole } from '@app/contracts';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useSession } from './SessionProvider';

/** Only same-site paths, so ?next= can't be used as an open redirect. */
export function safeNextPath(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

export function RequireSession({ role, children }: { role?: UserRole; children: ReactNode }) {
  const { status, user } = useSession();
  const location = useLocation();

  if (status === 'loading') return null;
  if (!user) return <Navigate to={`/sign-in?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (role && user.role !== role) {
    return (
      <section>
        <h1 className="page-title">You don’t have access to this page.</h1>
        <p className="lede">Ask an administrator if you think you should.</p>
      </section>
    );
  }
  return children;
}
