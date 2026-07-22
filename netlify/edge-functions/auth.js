/* ============================================================================
   auth.js — Netlify Edge Function that puts the whole site behind a login.

   Enforces HTTP Basic Auth using two environment variables set in the Netlify
   dashboard (Site settings → Environment variables) — NOT in this repo:

       SITE_USER       e.g. "sectigo"      (optional; defaults to "sectigo")
       SITE_PASSWORD   a strong shared password (required)

   The browser shows a native login prompt; on success the request falls
   through to the static asset. The uploaded support data is still processed
   entirely in the browser — this gate only controls who can open the page.

   For real SSO (per-person logins tied to your identity provider) instead of
   a shared password, use Netlify's paid password/SSO protection, or swap this
   for an OAuth edge function — happy to add that on request.
============================================================================ */
export default async (request, context) => {
  const user = (globalThis.Netlify?.env?.get('SITE_USER')) || 'sectigo';
  const pass = globalThis.Netlify?.env?.get('SITE_PASSWORD');

  // Fail closed: if no password is configured, do not serve the app.
  if (!pass) {
    return new Response('This site is not configured yet: set SITE_PASSWORD in Netlify.', {
      status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  const expected = 'Basic ' + btoa(`${user}:${pass}`);
  const provided = request.headers.get('authorization') || '';

  if (!timingSafeEqual(provided, expected)) {
    return new Response('Authentication required.', {
      status: 401,
      headers: {
        'WWW-Authenticate': 'Basic realm="Support KPI Board", charset="UTF-8"',
        'content-type': 'text/plain; charset=utf-8',
      },
    });
  }
  return context.next();
};

/* length-independent-ish constant-time string compare */
function timingSafeEqual(a, b) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export const config = { path: '/*' };
