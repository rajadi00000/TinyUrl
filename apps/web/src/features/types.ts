import type { RouteObject } from 'react-router';

export interface NavItem {
  label: string;
  to: string;
  /** Who sees the item. Defaults to everyone. */
  visibleTo?: 'everyone' | 'signed-in' | 'signed-out' | 'admin';
}

/**
 * A self-contained area of the site (a tool, accounts, admin, ...).
 * Register new features in src/features/registry.ts.
 */
export interface Feature {
  id: string;
  /** Routes rendered inside the root layout. */
  routes: RouteObject[];
  /** Entries for the main navigation. */
  nav?: NavItem[];
}
