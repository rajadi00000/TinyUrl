import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <section>
      <h1 className="headline">Nothing lives at this address.</h1>
      <p className="lede">
        If you followed a short link, it may have expired or been mistyped. Check it with whoever sent it.
      </p>
      <p className="actions">
        <Link className="btn-primary" to="/">
          Shorten a new link
        </Link>
      </p>
    </section>
  );
}
