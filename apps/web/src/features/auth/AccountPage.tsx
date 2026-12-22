import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { formatDate } from '../../shared/lib/format';
import { useSession } from '../../shared/session/SessionProvider';

export default function AccountPage() {
  const { user, signOut } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  async function handleSignOut() {
    setBusy(true);
    try {
      await signOut();
      navigate('/', { replace: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1 className="page-title">Account</h1>
      <dl className="details">
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Role</dt>
        <dd>{user.role === 'admin' ? 'Administrator' : 'Member'}</dd>
        <dt>Member since</dt>
        <dd>{formatDate(user.createdAt)}</dd>
      </dl>
      <p className="actions">
        <Link className="btn-primary" to="/links">
          My links
        </Link>
        <button type="button" className="btn-text" disabled={busy} onClick={() => void handleSignOut()}>
          {busy ? 'Signing out…' : 'Sign out'}
        </button>
      </p>
    </section>
  );
}
