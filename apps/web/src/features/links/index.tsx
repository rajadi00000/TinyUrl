import { lazy } from 'react';
import { RequireSession } from '../../shared/session/RequireSession';
import type { Feature } from '../types';

const LinkShortenerPage = lazy(() => import('./LinkShortenerPage'));
const MyLinksPage = lazy(() => import('./MyLinksPage'));
const ReportPage = lazy(() => import('./ReportPage'));

export const linksFeature: Feature = {
  id: 'links',
  routes: [
    { index: true, element: <LinkShortenerPage /> },
    {
      path: 'links',
      element: (
        <RequireSession>
          <MyLinksPage />
        </RequireSession>
      ),
    },
    { path: 'report', element: <ReportPage /> },
  ],
  nav: [
    { label: 'Shorten', to: '/' },
    { label: 'My links', to: '/links', visibleTo: 'signed-in' },
    { label: 'Report a link', to: '/report' },
  ],
};
