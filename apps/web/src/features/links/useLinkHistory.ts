import { useCallback, useEffect, useState } from 'react';
import type { ShortLink } from './api';

const STORAGE_KEY = 'links:history';
const LIMIT = 10;

export type HistoryEntry = Pick<ShortLink, 'code' | 'shortUrl' | 'originalUrl' | 'expiresAt'>;

function isHistoryEntry(value: unknown): value is HistoryEntry {
  const v = value as Partial<HistoryEntry> | null;
  return typeof v?.code === 'string' && typeof v.shortUrl === 'string' && typeof v.originalUrl === 'string';
}

function readHistory(): HistoryEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isHistoryEntry) : [];
  } catch {
    return [];
  }
}

/** Links created in this browser, newest first. Stored only in localStorage. */
export function useLinkHistory() {
  const [entries, setEntries] = useState<HistoryEntry[]>(readHistory);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // Storage can be unavailable (private mode, quota); history is best-effort.
    }
  }, [entries]);

  const add = useCallback((link: ShortLink) => {
    const { code, shortUrl, originalUrl, expiresAt } = link;
    setEntries((prev) => [{ code, shortUrl, originalUrl, expiresAt }, ...prev.filter((e) => e.code !== code)].slice(0, LIMIT));
  }, []);

  const clear = useCallback(() => setEntries([]), []);

  return { entries, add, clear };
}
