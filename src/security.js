/**
 * src/security.js — the response headers every netraindio response carries.
 *
 * Two places serve content, so both apply the same table:
 *
 *   pages/entry.js    the API, the embedded page, and anything the assets
 *                     binding answers — headers are set on the Response itself
 *   public/_headers   static assets served by the platform's own asset layer
 *
 * A `_headers` file only covers static-asset responses, never a response the
 * function generates, which is why the table also lives here in code.
 *
 * The page loads nothing from another origin — no fonts, no analytics, no CDN —
 * so the policy can stay tight. `style-src` allows inline styles because the
 * Pages 404 page ships a small `<style>` block; inline style cannot execute
 * script, and `script-src` stays at 'self'.
 */

export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  'cross-origin-opener-policy': 'same-origin',
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; '),
};

/**
 * Copy a response with the security headers added.
 *
 * A Response is immutable once constructed, so the headers are copied onto a new
 * one. A header the handler already set is left alone: `content-type` and
 * `cache-control` differ per route and must not be overwritten here.
 *
 * @param {Response} response
 * @returns {Response}
 */
export function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
