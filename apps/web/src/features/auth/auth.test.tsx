import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequireSession, safeNextPath } from '../../shared/session/RequireSession';
import { admin, member, mockApi, renderAt } from '../../test/utils';
import AdminPage from '../admin/AdminPage';
import { AuthForm } from './AuthForm';

afterEach(() => vi.unstubAllGlobals());

describe('AuthForm', () => {
  it('signs in and returns to the requested page', async () => {
    const fetchMock = mockApi({ 'POST /auth/sign-in': () => ({ status: 200, body: { user: member } }) });
    const user = userEvent.setup();
    const router = renderAt('/sign-in?next=/links', <AuthForm mode="sign-in" />, [{ path: '/links', element: <p>my links</p> }]);

    await user.type(screen.getByLabelText('Email'), 'me@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('my links')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/links');
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ email: 'me@example.com', password: 'correct horse battery' });
  });

  it('shows the server error for bad credentials', async () => {
    mockApi({
      'POST /auth/sign-in': () => ({
        status: 401,
        body: { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } },
      }),
    });
    const user = userEvent.setup();
    renderAt('/sign-in', <AuthForm mode="sign-in" />);
    await user.type(screen.getByLabelText('Email'), 'me@example.com');
    await user.type(screen.getByLabelText('Password'), 'nope');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Email or password is incorrect.');
  });

  it('checks password length before signing up', async () => {
    const fetchMock = mockApi({});
    const user = userEvent.setup();
    renderAt('/sign-up', <AuthForm mode="sign-up" />);
    await user.type(screen.getByLabelText('Email'), 'me@example.com');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/at least 10 characters/);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });
});

describe('RequireSession', () => {
  it('sends signed-out visitors to sign in', async () => {
    mockApi({});
    const router = renderAt(
      '/links',
      <RequireSession>
        <p>secret</p>
      </RequireSession>,
      [{ path: '/sign-in', element: <p>sign in page</p> }],
    );
    expect(await screen.findByText('sign in page')).toBeTruthy();
    expect(router.state.location.search).toBe('?next=%2Flinks');
  });

  it('blocks members from admin pages', async () => {
    mockApi({}, member);
    renderAt(
      '/admin',
      <RequireSession role="admin">
        <p>secret</p>
      </RequireSession>,
    );
    expect(await screen.findByText(/don’t have access/)).toBeTruthy();
    expect(screen.queryByText('secret')).toBeNull();
  });

  it.each([
    ['/links', '/links'],
    ['//evil.example', '/'],
    ['https://evil.example', '/'],
    [null, '/'],
  ])('safeNextPath(%j) → %j', (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});

describe('AdminPage', () => {
  it('disables a reported link and clears it from the queue', async () => {
    const reported = {
      id: 'r1',
      reason: 'phishing',
      details: 'fake bank',
      createdAt: '2026-12-20T00:00:00.000Z',
      link: {
        code: 'abc1234',
        shortUrl: 'http://sho.rt/abc1234',
        originalUrl: 'https://phish.example',
        createdAt: '2026-12-19T00:00:00.000Z',
        expiresAt: null,
        clicks: 9,
        status: 'active',
      },
    };
    const fetchMock = mockApi(
      {
        'GET /links/reports': () => ({ status: 200, body: { items: [reported], nextCursor: null } }),
        'PATCH /links/abc1234/status': (body) => ({ status: 200, body: { ...reported.link, ...(body as object) } }),
      },
      admin,
    );
    const user = userEvent.setup();
    renderAt('/admin', <AdminPage />);

    expect(await screen.findByText('“fake bank”')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Disable link' }));

    expect(await screen.findByText('No open reports.')).toBeTruthy();
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(JSON.parse(patch[1]!.body as string)).toEqual({ status: 'disabled', reason: 'moderation' });
  });
});
