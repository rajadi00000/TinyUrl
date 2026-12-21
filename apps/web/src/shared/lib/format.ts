const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

/** "https://example.com/x" -> "example.com/x" */
export function stripProtocol(url: string): string {
  return url.replace(/^https?:\/\//, '');
}
