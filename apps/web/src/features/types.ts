import type { RouteObject } from 'react-router';

export interface NavItem {
  label: string;
  to: string;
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
