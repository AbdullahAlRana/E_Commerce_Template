import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import express, { Request, Response } from 'express';
import { join } from 'node:path';
import { API_URL, PUBLIC_URL } from './server.config';

const browserFiles = join(import.meta.dirname, '../browser');
const site = new URL(PUBLIC_URL);
const app = express();
const angular = new AngularNodeAppEngine({ allowedHosts: [site.hostname] });

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(['User-agent: *', 'Disallow: /admin', 'Disallow: /pos', 'Disallow: /account', 'Disallow: /checkout', 'Disallow: /guest-order', '', `Sitemap: ${PUBLIC_URL}/sitemap.xml`, ''].join('\n'));
});

/** The API writes these files; search engines expect them on the store's own address. */
async function feed(name: string, res: Response) {
  try {
    const r = await fetch(`${API_URL}/api/seo/${name}`, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`API answered ${r.status}`);
    res.type('application/xml').setHeader('Cache-Control', 'public, max-age=600');
    res.send(await r.text());
  } catch (e) {
    console.error(`${name} could not be loaded.`, e);
    res.status(503).setHeader('Retry-After', '300').end();
  }
}
app.get('/sitemap.xml', (_req, res) => feed('sitemap.xml', res));
app.get('/google-products.xml', (_req, res) => feed('google-products.xml', res));

app.use(express.static(browserFiles, {
  index: false,
  redirect: false,
  setHeaders(res, file) {
    // File names with a content hash never change; everything else (sw.js, the offline shell) must be re-checked.
    res.setHeader('Cache-Control', /-[A-Z0-9]{8}\.\w+$/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (file.endsWith('.html')) res.setHeader('X-Robots-Tag', 'noindex');
  }
}));

app.use((req: Request, res: Response, next) => {
  // Pages are always written for the store's own address, whatever Host or forwarding headers a request brings.
  for (const name of Object.keys(req.headers)) if (name.startsWith('x-forwarded-') || name === 'forwarded') delete req.headers[name];
  req.headers.host = site.host;
  angular.handle(req).then(page => page ? writeResponseToNodeResponse(page, res) : next()).catch(next);
});

if (isMainModule(import.meta.url)) {
  if (!process.env['SITE_URL']) { console.error('Set SITE_URL to the store\'s public address (e.g. https://www.example.com) before starting. Search engines are given links to it.'); process.exit(1); }
  const port = process.env['PORT'] || 4000;
  app.listen(port, () => console.log(`Store running on port ${port} for ${PUBLIC_URL}, API at ${API_URL}`));
}

/** Used by the Angular dev server. */
export const reqHandler = createNodeRequestHandler(app);
