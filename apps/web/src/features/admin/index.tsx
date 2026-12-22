import { lazy } from 'react';
import { RequireSession } from '../../shared/session/RequireSession';
import type { Feature } from '../types';

const AdminPage = lazy(() => import('./AdminPage'));

export const adminFeature: Feature = {
  id: 'admin',
  routes: [
    {
      path: 'admin',
      element: (
        <RequireSession role="admin">
          <AdminPage />
        </RequireSession>
      ),
    },
  ],
  nav: [{ label: 'Admin', to: '/admin', visibleTo: 'admin' }],
};
