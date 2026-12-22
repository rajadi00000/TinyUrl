import { lazy } from 'react';
import { RequireSession } from '../../shared/session/RequireSession';
import type { Feature } from '../types';
import { AuthForm } from './AuthForm';

const AccountPage = lazy(() => import('./AccountPage'));

export const authFeature: Feature = {
  id: 'auth',
  routes: [
    { path: 'sign-in', element: <AuthForm key="sign-in" mode="sign-in" /> },
    { path: 'sign-up', element: <AuthForm key="sign-up" mode="sign-up" /> },
    {
      path: 'account',
      element: (
        <RequireSession>
          <AccountPage />
        </RequireSession>
      ),
    },
  ],
  nav: [
    { label: 'Sign in', to: '/sign-in', visibleTo: 'signed-out' },
    { label: 'Account', to: '/account', visibleTo: 'signed-in' },
  ],
};
