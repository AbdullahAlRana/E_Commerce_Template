import { RenderMode, ServerRoute } from '@angular/ssr';

/** Personal and staff pages: built in the browser and kept out of search results. */
const PRIVATE = ['cart', 'checkout', 'guest-order/**', 'bag-reminders/stop', 'orders', 'orders/**', 'login', 'register', 'verify-email', 'reset-password', 'verify-phone', 'profile', 'addresses', 'wishlist',
  'account', 'account/**', 'admin', 'admin/**', 'pos', 'newsletter/unsubscribe'];

export const serverRoutes: ServerRoute[] = [
  ...PRIVATE.map((path): ServerRoute => ({ path, renderMode: RenderMode.Client, headers: { 'X-Robots-Tag': 'noindex' } })),
  // Everything a shopper can find through a search engine arrives as complete HTML.
  { path: '**', renderMode: RenderMode.Server }
];
