import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ShortLink } from './api';
import LinkShortenerPage from './LinkShortenerPage';

const link: ShortLink = {
  code: 'abc1234',
  shortUrl: 'http://localhost:3000/abc1234',
  originalUrl: 'https://example.com/long',
  createdAt: '2026-12-21T00:00:00.000Z',
  expiresAt: null,
  clicks: 0,
};

type Handler = (url: string, init?: RequestInit) => { status: number; body: unknown };

function mockFetch(handler: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { status, body } = handler(String(input), init);
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LinkShortenerPage', () => {
  it('shortens a link, shows the ticket and remembers it', async () => {
    const fetchMock = mockFetch((_url, init) =>
      init?.method === 'POST' ? { status: 201, body: link } : { status: 200, body: { ...link, clicks: 3 } },
    );
    const user = userEvent.setup();
    render(<LinkShortenerPage />);

    expect(screen.getByText(/Links you shorten appear here/)).toBeTruthy();

    await user.type(screen.getByLabelText('Long link'), 'example.com/long');
    await user.click(screen.getByRole('button', { name: 'Shorten' }));

    expect(await screen.findAllByText('localhost:3000/abc1234')).toHaveLength(2);
    expect(await screen.findByText('3 clicks')).toBeTruthy();
    expect(screen.getByText('Never expires')).toBeTruthy();
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ url: 'example.com/long' });
    expect(JSON.parse(localStorage.getItem('links:history')!)).toHaveLength(1);
  });

  it('shows the error message returned by the API', async () => {
    mockFetch(() => ({
      status: 409,
      body: { error: { code: 'ALIAS_TAKEN', message: 'The ending "promo" is already taken. Try a different one.' } },
    }));
    const user = userEvent.setup();
    render(<LinkShortenerPage />);

    await user.type(screen.getByLabelText('Long link'), 'https://example.com');
    await user.click(screen.getByRole('button', { name: 'Shorten' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The ending "promo" is already taken. Try a different one.',
    );
  });

  it('asks for a link when submitted empty, without calling the API', async () => {
    const fetchMock = mockFetch(() => ({ status: 500, body: null }));
    const user = userEvent.setup();
    render(<LinkShortenerPage />);

    await user.click(screen.getByRole('button', { name: 'Shorten' }));

    expect(screen.getByRole('alert').textContent).toBe('Paste a link to shorten.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
