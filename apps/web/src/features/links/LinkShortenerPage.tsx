import { useState } from 'react';
import type { ShortLink } from './api';
import { LinkTicket } from './LinkTicket';
import { RecentLinks } from './RecentLinks';
import { ShortenForm } from './ShortenForm';
import { useLinkHistory } from './useLinkHistory';

export default function LinkShortenerPage() {
  const [latest, setLatest] = useState<ShortLink | null>(null);
  const history = useLinkHistory();

  function handleCreated(link: ShortLink) {
    setLatest(link);
    history.add(link);
  }

  return (
    <>
      <section>
        <h1 className="headline">Make long links short.</h1>
        <p className="lede">Paste a link and get a short one you can share anywhere.</p>
      </section>

      <ShortenForm onCreated={handleCreated} />

      <div aria-live="polite">{latest && <LinkTicket key={latest.code} link={latest} />}</div>

      <RecentLinks entries={history.entries} onClear={history.clear} />
    </>
  );
}
