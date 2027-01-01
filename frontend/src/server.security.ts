import { createHash } from 'node:crypto';

/**
 * Tells browsers what a page may do. Only the store's own scripts run, so text that someone managed to slip into a page
 * can't run as code, and no other site can show the store inside its own page to trick people into clicking.
 */
const RULES = [
  `default-src 'self'`,
  `base-uri 'self'`,
  `object-src 'none'`,
  `frame-src 'self'`, // receipts are printed from a hidden frame
  `frame-ancestors 'none'`,
  `form-action 'self'`,
  `style-src 'self' 'unsafe-inline'`, // Angular puts each component's styles in the page
  `img-src 'self' https: data: blob:`, // product photos can be anywhere on the web
  `media-src 'self' https: blob:`,
  `font-src 'self' data:`,
  `worker-src 'self'`,
  `manifest-src 'self'`
];

const sha = (code: string) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`;

/** The rules for one page, allowing exactly the inline scripts that Angular wrote into it. */
export function contentSecurityPolicy(html: string, site: URL): string {
  // Scripts with a type such as JSON are data; browsers don't run them.
  const scripts = [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes = '', code]) => code && !/\ssrc\s*=/i.test(attributes) && !/\stype\s*=\s*["']?(application\/|text\/template)/i.test(attributes)).map(m => sha(m[2]));
  // Angular loads the full stylesheet with onload="this.media='all'".
  const handlers = [...html.matchAll(/<link\b[^>]*\sonload="(this\.media='[a-z]+')"/gi)].map(m => sha(m[1]));
  const allowed = new Set([...scripts, ...(handlers.length ? [`'unsafe-hashes'`, ...handlers] : [])]);
  // Older browsers don't count live updates (WebSocket) as 'self'.
  const live = `${site.protocol === 'https:' ? 'wss' : 'ws'}://${site.host}`;
  return [...RULES, `connect-src 'self' ${live}`, ['script-src', `'self'`, ...allowed].join(' ')].join('; ');
}

/** Sent with everything. */
export function securityHeaders(site: URL): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY', // for browsers that don't know frame-ancestors
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    ...(site.protocol === 'https:' && { 'Strict-Transport-Security': 'max-age=31536000' })
  };
}
