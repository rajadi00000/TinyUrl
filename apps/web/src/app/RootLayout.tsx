import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { features } from '../features/registry';
import styles from './RootLayout.module.css';

const navItems = features.flatMap((feature) => feature.nav ?? []);

export function RootLayout() {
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
