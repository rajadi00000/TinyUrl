import type { UserDto } from '@app/contracts';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { vi } from 'vitest';
import { SessionProvider } from '../shared/session/SessionProvider';

type Handler = (body: unknown, url: URL) => { status: number; body?: unknown };

/** Mocks fetch with a "METHOD /path" → handler table (paths relative to /api/v1, query ignored). */
export function mockApi(routes: Record<string, Handler>, user: UserDto | null = null) {
  const table: Record<string, Handler> = { 'GET /auth/session': () => ({ status: 200, body: { user } }), ...routes };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const key = `${init?.method ?? 'GET'} ${url.pathname.replace(/^\/api\/v1/, '')}`;
    const handler = table[key];
    if (!handler) return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: key } }), { status: 404 });
    const { status, body } = handler(init?.body ? JSON.parse(String(init.body)) : undefined, url);
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export const member: UserDto = { id: 'u1', email: 'me@example.com', role: 'user', createdAt: '2026-01-01T00:00:00.000Z' };
export const admin: UserDto = { ...member, id: 'u2', email: 'admin@example.com', role: 'admin' };

/** Renders `element` at `path` with the session provider and a memory router. */
export function renderAt(path: string, element: ReactElement, extraRoutes: RouteObject[] = []) {
  const router = createMemoryRouter([{ path: path.split('?')[0], element }, ...extraRoutes], { initialEntries: [path] });
  render(
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  return router;
}
