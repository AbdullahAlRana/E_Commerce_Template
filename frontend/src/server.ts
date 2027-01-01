import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import express, { Request as Req, Response as Res } from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_URL, PUBLIC_URL } from './server.config';
import { CategoryNode } from './app/core/models';
import { DEFAULT_STORE_SETTINGS, StoreSettings } from './app/core/services/store-settings.service';
import { llmsText } from './server.llms';
import { contentSecurityPolicy, securityHeaders } from './server.security';

const browserFiles = join(import.meta.dirname, '../browser');
const site = new URL(PUBLIC_URL);
const app = express();
const angular = new AngularNodeAppEngine({ allowedHosts: [site.hostname] });

/** The dev server adds its own scripts to pages, so the page rules only apply to the built store. */
const production = isMainModule(import.meta.url);
const headers = securityHeaders(site);

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set(headers);
  next();
});

app.get('/robots.txt', (_req, res) => {
  // "*" includes AI assistants (ChatGPT, Claude, Perplexity, Gemini): they may read and recommend the store.
  res.type('text/plain').send(['User-agent: *', 'Disallow: /admin', 'Disallow: /pos', 'Disallow: /account', 'Disallow: /checkout', 'Disallow: /guest-order', '', `Sitemap: ${PUBLIC_URL}/sitemap.xml`, ''].join('\n'));
});

/** Settings and categories for /llms.txt. */
const api = async <T>(path: string): Promise<T> => {
  const r = await fetch(`${API_URL}/api/${path}`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`API answered ${r.status}`);
  return r.json() as Promise<T>;
};
app.get('/llms.txt', async (_req, res) => {
  try {
    const [settings, categories] = await Promise.all([api<Partial<StoreSettings>>('settings'), api<CategoryNode[]>('categories/tree')]);
    res.type('text/plain').setHeader('Cache-Control', 'public, max-age=600');
    res.send(llmsText({ ...DEFAULT_STORE_SETTINGS, ...settings }, categories, PUBLIC_URL));
  } catch (e) {
    console.error('llms.txt could not be written.', e);
    res.status(503).setHeader('Retry-After', '300').end();
  }
});

/** The API writes these files; search engines expect them on the store's own address. */
async function feed(name: string, res: Res, type = 'application/xml') {
  try {
    const r = await fetch(`${API_URL}/api/seo/${name}`, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`API answered ${r.status}`);
    res.type(type).setHeader('Cache-Control', 'public, max-age=600');
    res.send(await r.text());
  } catch (e) {
    console.error(`${name} could not be loaded.`, e);
    res.status(503).setHeader('Retry-After', '300').end();
  }
}
app.get('/sitemap.xml', (_req, res) => feed('sitemap.xml', res));
app.get('/google-products.xml', (_req, res) => feed('google-products.xml', res));
app.get('/products.md', (_req, res) => feed('products.md', res, 'text/markdown'));

const fileRules = new Map<string, string>();
app.use(express.static(browserFiles, {
  index: false,
  redirect: false,
  setHeaders(res, file) {
    // File names with a content hash never change; everything else (sw.js, the offline shell) must be re-checked.
    res.setHeader('Cache-Control', /-[A-Z0-9]{8}\.\w+$/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (file.endsWith('.html')) {
      res.setHeader('X-Robots-Tag', 'noindex');
      let rules = fileRules.get(file);
      if (!rules) fileRules.set(file, rules = contentSecurityPolicy(readFileSync(file, 'utf8'), site));
      res.setHeader('Content-Security-Policy', rules);
    }
  }
}));

app.use((req: Req, res: Res, next) => {
  // Pages are always written for the store's own address, whatever Host or forwarding headers a request brings.
  for (const name of Object.keys(req.headers)) if (name.startsWith('x-forwarded-') || name === 'forwarded') delete req.headers[name];
  req.headers.host = site.host;
  angular.handle(req).then(async page => {
    if (!page) return next();
    if (!production || !page.headers.get('content-type')?.startsWith('text/html')) return writeResponseToNodeResponse(page, res);
    const html = await page.text();
    const answer = new Response(html, page);
    answer.headers.set('Content-Security-Policy', contentSecurityPolicy(html, site));
    return writeResponseToNodeResponse(answer, res);
  }).catch(next);
});

if (production) {
  if (!process.env['SITE_URL']) { console.error('Set SITE_URL to the store\'s public address (e.g. https://www.example.com) before starting. Search engines are given links to it.'); process.exit(1); }
  const port = process.env['PORT'] || 4000;
  app.listen(port, () => console.log(`Store running on port ${port} for ${PUBLIC_URL}, API at ${API_URL}`));
}

/** Used by the Angular dev server. */
export const reqHandler = createNodeRequestHandler(app);
