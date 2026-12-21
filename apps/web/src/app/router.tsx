import { createBrowserRouter } from 'react-router';
import { features } from '../features/registry';
import { NotFoundPage } from '../pages/NotFoundPage';
import { RootLayout } from './RootLayout';
import { RouteError } from './RouteError';

export const router = createBrowserRouter(
  [
    {
      element: <RootLayout />,
      errorElement: <RouteError />,
      children: [...features.flatMap((feature) => feature.routes), { path: '*', element: <NotFoundPage /> }],
    },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' },
);
