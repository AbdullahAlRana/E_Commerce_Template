import { DOCUMENT } from '@angular/common';
import { Injectable, InjectionToken, LOCALE_ID, RESPONSE_INIT, TransferState, inject, makeStateKey } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { NavigationStart, Router } from '@angular/router';
import { SITE } from '../core/site.config';
import { StoreSettingsService, moneyText } from '../core/services/store-settings.service';

export interface Crumb { label: string; link?: string | any[]; queryParams?: Record<string, unknown>; }

/** The store's public address (SITE_URL on the server), so links to it are right behind any proxy. */
export const SITE_URL = new InjectionToken<string>('SITE_URL');
const SITE_URL_STATE = makeStateKey<string>('siteUrl');

export interface PageSeo {
  title?: string;
  description?: string;
  image?: string | null;
  /** The one address search engines should list for this page, e.g. "/products?page=2". Default: the path without filters. */
  path?: string;
  type?: 'website' | 'product';
  /** Keep this page out of search results. */
  noindex?: boolean;
}

/** What search engines and link previews read: title, description, canonical address, structured data and the HTTP status. */
@Injectable({ providedIn: 'root' })
export class SeoService {
  private title = inject(Title);
  private meta = inject(Meta);
  private doc = inject(DOCUMENT);
  private store = inject(StoreSettingsService);
  private locale = inject(LOCALE_ID);
  private router = inject(Router);
  private state = inject(TransferState);
  /** The HTTP response while rendering on the server; null in the browser. */
  private response = inject(RESPONSE_INIT, { optional: true });
  private site: string;

  constructor() {
    const configured = inject(SITE_URL, { optional: true });
    if (configured) this.state.set(SITE_URL_STATE, configured);
    this.site = (configured ?? this.state.get(SITE_URL_STATE, this.doc.location.origin)).replace(/\/+$/, '');
    // Nothing from the previous page may describe the next one.
    this.router.events.subscribe(e => { if (e instanceof NavigationStart && path(e.url) !== path(this.router.url)) this.reset(); });
  }

  set(page: PageSeo) {
    const s = this.store.settings();
    const site = s.storeName || 'Everyday';
    const freeOver = s.freeShippingThreshold == null || s.deliveryByArea ? '' : ` Complimentary delivery on orders over ${this.money(s.freeShippingThreshold)}.`;
    const fallback = `Considered essentials for the spaces you live in and the moments you make.${freeOver}`;
    const full = page.title ? `${page.title} · ${site}` : `${site} — Considered essentials for everyday living`;
    const description = shorten(page.description || fallback);
    const url = this.absolute(page.path ?? path(this.router.getCurrentNavigation()?.extractedUrl.toString() ?? this.router.url));
    this.title.setTitle(full);
    this.meta.updateTag({ name: 'description', content: description });
    const og: Record<string, string> = { 'og:title': full, 'og:description': description, 'og:type': page.type ?? 'website', 'og:url': url, 'og:site_name': site };
    for (const [property, content] of Object.entries(og)) this.meta.updateTag({ property, content });
    if (page.image) this.meta.updateTag({ property: 'og:image', content: this.absolute(page.image) }); else this.meta.removeTag("property='og:image'");
    this.meta.updateTag({ name: 'twitter:card', content: page.image ? 'summary_large_image' : 'summary' });
    if (SITE.googleSiteVerification) this.meta.updateTag({ name: 'google-site-verification', content: SITE.googleSiteVerification });
    this.robots(!!page.noindex);
    // A page kept out of search must not name an address to list.
    if (page.noindex) this.canonicalLink()?.remove(); else this.canonical(url);
  }

  /** For pages that don't exist: a real 404 for search engines, and no listing. */
  notFound() { this.status(404); this.robots(true); this.canonicalLink()?.remove(); }
  /** The API couldn't be reached. 503 tells search engines to come back later instead of dropping the page. */
  unavailable() { this.status(503); }
  /** The page has moved for good. Call before navigating to the new address. */
  moved() { this.status(301); }
  private status(code: number) { if (this.response) this.response.status = code; }

  absolute(url: string) { return url.startsWith('/') ? this.site + url : url; }

  /** schema.org data for rich results; null removes it. */
  structured(id: string, data: Record<string, unknown> | null) {
    let el = this.doc.getElementById(id);
    if (!data) { el?.remove(); return; }
    if (!el) { el = this.doc.createElement('script'); el.id = id; el.setAttribute('type', 'application/ld+json'); this.doc.head.appendChild(el); }
    // Escaped so that text written by shoppers can't close the script tag.
    el.textContent = JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c');
  }

  /** schema.org BreadcrumbList so search results can show the trail. */
  breadcrumbs(items: Crumb[]) {
    this.structured('ld-breadcrumbs', {
      '@type': 'BreadcrumbList',
      itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.label, ...(c.link ? { item: this.absolute(Array.isArray(c.link) ? c.link.join('/').replace('//', '/') : c.link) } : {}) }))
    });
  }

  private reset() {
    this.robots(false);
    this.canonicalLink()?.remove();
    this.meta.removeTag("property='og:image'");
    this.meta.removeTag("property='og:url'");
    ['ld-product', 'ld-breadcrumbs', 'ld-site', 'ld-faq', 'ld-list'].forEach(id => this.structured(id, null));
  }
  private robots(hide: boolean) { this.meta.updateTag({ name: 'robots', content: hide ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1' }); }
  private canonicalLink() { return this.doc.querySelector<HTMLLinkElement>('link[rel="canonical"]'); }
  private canonical(url: string) {
    let link = this.canonicalLink();
    if (!link) { link = this.doc.createElement('link'); link.rel = 'canonical'; this.doc.head.appendChild(link); }
    link.setAttribute('href', url);
  }
  private money = (v: number) => moneyText(v, this.store.settings().currency, this.locale);
}

const path = (url: string) => url.split(/[?#]/)[0] || '/';
function shorten(text: string, max = 160) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : flat;
}
