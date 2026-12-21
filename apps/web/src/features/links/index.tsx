import { lazy } from 'react';
import type { Feature } from '../types';

const LinkShortenerPage = lazy(() => import('./LinkShortenerPage'));

export const linksFeature: Feature = {
  id: 'links',
  routes: [{ index: true, element: <LinkShortenerPage /> }],
  nav: [{ label: 'Shorten a link', to: '/' }],
};
