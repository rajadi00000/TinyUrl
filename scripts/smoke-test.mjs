#!/usr/bin/env node
// Post-deploy checks against live URLs.
// Usage: WEB_URL=https://<user>.github.io/<repo>/ [API_URL=https://api.example.com] node scripts/smoke-test.mjs

const WEB_URL = process.env.WEB_URL;
const API_URL = process.env.API_URL?.replace(/\/+$/, '');
const ATTEMPTS = Number(process.env.SMOKE_ATTEMPTS ?? 6);
const DELAY_MS = Number(process.env.SMOKE_DELAY_MS ?? 10_000);

if (!WEB_URL) {
  console.error('WEB_URL is required.');
  process.exit(2);
}
const webUrl = new URL(WEB_URL.endsWith('/') ? WEB_URL : `${WEB_URL}/`);
const SHELL_MARKER = '<div id="root">';

let failures = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// Retries absorb CDN propagation delay right after a deploy.
async function check(name, fn) {
  for (let attempt = 1; ; attempt++) {
    try {
      await fn();
      console.log(`✔ ${name}`);
      return;
    } catch (err) {
      if (attempt >= ATTEMPTS) {
        failures++;
        console.error(`✖ ${name}: ${err.message}`);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    }
  }
}

await check('web app loads', async () => {
  const res = await fetch(webUrl);
  assert(res.ok, `GET ${webUrl} returned ${res.status}`);
  const html = await res.text();
  assert(html.includes(SHELL_MARKER), 'index.html has no #root element');
  const script = html.match(/<script[^>]+src="([^"]+\.js)"/)?.[1];
  assert(script, 'no module script in index.html');
  const js = await fetch(new URL(script, webUrl));
  assert(js.ok, `GET ${script} returned ${js.status} (is the Vite base path right?)`);
});

await check('deep links fall back to the app shell', async () => {
  const res = await fetch(new URL('smoke-test/deep/link', webUrl));
  const html = await res.text();
  assert(html.includes(SHELL_MARKER), `deep link returned ${res.status} without the app shell (missing 404.html?)`);
});

if (!API_URL) {
  console.warn('⚠ API_URL not set: skipped API checks. The site cannot create links until an API is deployed and configured.');
} else {
  const origin = webUrl.origin;

  await check('API is healthy', async () => {
    const res = await fetch(`${API_URL}/health`);
    assert(res.ok, `GET /health returned ${res.status}`);
    assert((await res.json()).status === 'ok', 'unexpected /health body');
  });

  await check(`API allows requests from ${origin} (CORS)`, async () => {
    const res = await fetch(`${API_URL}/api/v1/links`, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    const allowed = res.headers.get('access-control-allow-origin');
    assert(allowed === origin, `preflight allowed "${allowed}"; add ${origin} to the server's CORS_ORIGINS`);
  });

  await check('create link → redirect → click counted', async () => {
    const target = `https://example.com/smoke-test?run=${Date.now()}`;
    const created = await fetch(`${API_URL}/api/v1/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ url: target, expiresInDays: 1 }),
    });
    assert(created.status === 201, `POST /api/v1/links returned ${created.status}`);
    const link = await created.json();

    const redirect = await fetch(link.shortUrl, { redirect: 'manual' });
    assert(redirect.status === 302, `GET ${link.shortUrl} returned ${redirect.status}`);
    assert(redirect.headers.get('location') === target, `redirected to ${redirect.headers.get('location')}`);

    const stats = await (await fetch(`${API_URL}/api/v1/links/${link.code}`)).json();
    assert(stats.clicks >= 1, `click count is ${stats.clicks}`);
  });
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll smoke checks passed.');
