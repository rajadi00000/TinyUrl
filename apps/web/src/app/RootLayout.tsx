import type { UserDto } from '@app/contracts';
import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { features } from '../features/registry';
import type { NavItem } from '../features/types';
import { useSession } from '../shared/session/SessionProvider';
import styles from './RootLayout.module.css';

const allNavItems = features.flatMap((feature) => feature.nav ?? []);

function isVisible(item: NavItem, user: UserDto | null): boolean {
  switch (item.visibleTo ?? 'everyone') {
    case 'everyone':
      return true;
    case 'signed-in':
      return user !== null;
    case 'signed-out':
      return user === null;
    case 'admin':
      return user?.role === 'admin';
  }
}

export function RootLayout() {
  const { status, user } = useSession();
  // Hide session-dependent items until the session is known, to avoid a flash of the wrong nav.
  const navItems = allNavItems.filter((item) =>
    status === 'ready' ? isVisible(item, user) : (item.visibleTo ?? 'everyone') === 'everyone',
  );

  return (
    <>
      <header className={styles.masthead}>
        <Link className={styles.wordmark} to="/">
          tiny<span className={styles.slash}>/</span>url
        </Link>
        {navItems.length > 1 && (
          <nav aria-label="Main">
            <ul className={styles.nav}>
              {navItems.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end className={styles.navLink}>
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>
      <main className={styles.page}>
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </main>
    </>
  );
}
