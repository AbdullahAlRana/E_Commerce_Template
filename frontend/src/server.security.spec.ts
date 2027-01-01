import { createHash } from 'node:crypto';
import { contentSecurityPolicy, securityHeaders } from './server.security';

const sha = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const scripts = (html: string) => contentSecurityPolicy(html, new URL('https://shop.test')).split('; ').find(r => r.startsWith('script-src'));

describe('What a page may do', () => {
  it('runs only its own files and the inline scripts Angular wrote', () => {
    expect(scripts(`<script src="main.js" type="module"></script><script type="text/javascript" id="ng-event-dispatch-contract">a()</script><script>b()</script><script id="ng-state" type="application/json">{}</script>`))
      .toBe(`script-src 'self' ${sha('a()')} ${sha('b()')}`);
    expect(scripts('<p>no scripts</p>')).toBe(`script-src 'self'`);
  });
  it('lets the late stylesheet load and no other handler', () => {
    expect(scripts(`<link rel="stylesheet" href="a.css" media="print" onload="this.media='all'"><img onerror="steal()">`)).toBe(`script-src 'self' 'unsafe-hashes' ${sha(`this.media='all'`)}`);
  });
  it('asks for HTTPS only when the store has it', () => {
    expect(securityHeaders(new URL('https://shop.test'))['Strict-Transport-Security']).toBeTruthy();
    expect(securityHeaders(new URL('http://localhost'))['Strict-Transport-Security']).toBeUndefined();
  });
});
