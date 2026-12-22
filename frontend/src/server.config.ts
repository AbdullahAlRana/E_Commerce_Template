/** Addresses the web server needs, from environment variables (see README, "Search engines"). */
const clean = (url: string | undefined, fallback: string) => (url?.trim() || fallback).replace(/\/+$/, '');

/** Where shoppers reach the store, e.g. https://www.example.com. Used in canonical links, sitemap and robots.txt. */
export const PUBLIC_URL = clean(process.env['SITE_URL'], 'http://localhost:4200');
/** Where this server reaches the API, without /api. */
export const API_URL = clean(process.env['API_URL'], 'http://localhost:5062');
