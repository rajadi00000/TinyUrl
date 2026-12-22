import type { LinkDto } from '@app/contracts';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { member, mockApi, renderAt } from '../../test/utils';
import LinkShortenerPage from './LinkShortenerPage';
import MyLinksPage from './MyLinksPage';
import { extractCode } from './ReportPage';

const link: LinkDto = {
  code: 'abc1234',
  shortUrl: 'http://localhost:3000/abc1234',
  originalUrl: 'https://example.com/long',
  createdAt: '2026-12-21T00:00:00.000Z',
  expiresAt: null,
  clicks: 0,
  status: 'active',
};

afterEach(() => vi.unstubAllGlobals());

describe('LinkShortenerPage', () => {
  it('shortens a link, shows the ticket and remembers it', async () => {
    const fetchMock = mockApi({
      'POST /links': () => ({ status: 201, body: link }),
      'GET /links/abc1234': () => ({ status: 200, body: { ...link, clicks: 3 } }),
    });
    const user = userEvent.setup();
    renderAt('/', <LinkShortenerPage />);

    expect(await screen.findByText(/to keep your links/)).toBeTruthy();
    await user.type(screen.getByLabelText('Long link'), 'example.com/long');
    await user.click(screen.getByRole('button', { name: 'Shorten' }));

    expect(await screen.findAllByText('localhost:3000/abc1234')).toHaveLength(2);
    expect(await screen.findByText('3 clicks')).toBeTruthy();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ url: 'example.com/long' });
    expect(post[1]!.credentials).toBe('include');
    expect(JSON.parse(localStorage.getItem('links:history')!)).toHaveLength(1);
  });

  it('shows the error message returned by the API', async () => {
    mockApi({
      'POST /links': () => ({
        status: 409,
        body: { error: { code: 'ALIAS_TAKEN', message: 'The ending "promo" is already taken. Try a different one.' } },
      }),
    });
    const user = userEvent.setup();
    renderAt('/', <LinkShortenerPage />);

    await user.type(screen.getByLabelText('Long link'), 'https://example.com');
    await user.click(screen.getByRole('button', { name: 'Shorten' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The ending "promo" is already taken. Try a different one.');
  });

  it('points signed-in users to their saved links', async () => {
    mockApi({}, member);
    renderAt('/', <LinkShortenerPage />);
    expect(await screen.findByRole('link', { name: 'My links' })).toBeTruthy();
  });
});

describe('MyLinksPage', () => {
  it('lists my links and shows daily clicks on demand', async () => {
    const days = Array.from({ length: 30 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, clicks: i === 29 ? 4 : 0 }));
    mockApi(
      {
        'GET /links': () => ({ status: 200, body: { items: [{ ...link, clicks: 4 }], nextCursor: null } }),
        'GET /links/abc1234/clicks': () => ({ status: 200, body: { code: 'abc1234', days } }),
      },
      member,
    );
    const user = userEvent.setup();
    renderAt('/links', <MyLinksPage />);

    expect(await screen.findByText('localhost:3000/abc1234')).toBeTruthy();
    expect(screen.getByText('4 clicks')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Daily clicks' }));
    expect(await screen.findByText(/4 clicks in the last 30 days/)).toBeTruthy();
  });
});

describe('extractCode', () => {
  it.each([
    ['https://sho.rt/abc1234', 'abc1234'],
    ['sho.rt/abc1234/', 'abc1234'],
    ['abc1234', 'abc1234'],
    ['https://sho.rt/abc1234?x=1#y', 'abc1234'],
  ])('%s → %s', (input, code) => {
    expect(extractCode(input)).toBe(code);
  });
});
