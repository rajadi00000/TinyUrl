import { Link } from 'react-router';

export function RouteError() {
  return (
    <main className="error-page">
      <h1 className="headline">This page failed to load.</h1>
      <p className="lede">Reload to try again. If it keeps happening, go back to the homepage.</p>
      <p className="actions">
        <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
          Reload page
        </button>
        <Link className="btn-text" to="/">
          Go to the homepage
        </Link>
      </p>
    </main>
  );
}
