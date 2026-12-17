import { DOCUMENT } from '@angular/common';
import { Injectable, LOCALE_ID, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { StoreSettingsService } from '../core/services/store-settings.service';

export interface Crumb { label: string; link?: string | any[]; queryParams?: Record<string, unknown>; }

/** Page title, meta description, canonical URL and structured breadcrumb data for search engines. */
@Injectable({ providedIn: 'root' })
export class SeoService {
  private title = inject(Title);
  private meta = inject(Meta);
  private doc = inject(DOCUMENT);
  private store = inject(StoreSettingsService);
  private locale = inject(LOCALE_ID);

  set(page: { title?: string; description?: string; image?: string | null }) {
    const s = this.store.settings();
    const site = s.storeName || 'Everyday';
    const freeOver = s.freeShippingThreshold == null ? '' : ` Complimentary delivery on orders over ${this.money(s.freeShippingThreshold)}.`;
    const fallback = `Considered essentials for the spaces you live in and the moments you make.${freeOver}`;
    const full = page.title ? `${page.title} · ${site}` : `${site} — Considered essentials for everyday living`;
    const description = (page.description || fallback).replace(/\s+/g, ' ').trim().slice(0, 160);
    this.title.setTitle(full);
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:title', content: full });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    if (page.image) this.meta.updateTag({ property: 'og:image', content: page.image }); else this.meta.removeTag("property='og:image'");
    this.canonical();
  }

  private money(v: number) {
    const c = this.store.settings().currency;
    try { return new Intl.NumberFormat(this.locale, { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(v); } catch { return `${v} ${c}`; }
  }

  private canonical() {
    let link = this.doc.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) { link = this.doc.createElement('link'); link.rel = 'canonical'; this.doc.head.appendChild(link); }
    const url = new URL(this.doc.location.href);
    url.hash = '';
    ['page', 'sort'].forEach(k => url.searchParams.delete(k));
    link.href = url.toString();
  }

  /** schema.org BreadcrumbList so search results can show the trail. */
  breadcrumbs(items: Crumb[]) {
    const origin = this.doc.location.origin;
    const data = {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.label, ...(c.link ? { item: origin + (Array.isArray(c.link) ? c.link.join('/') : c.link).replace('//', '/') } : {}) }))
    };
    let el = this.doc.getElementById('ld-breadcrumbs');
    if (!el) { el = this.doc.createElement('script'); el.id = 'ld-breadcrumbs'; el.setAttribute('type', 'application/ld+json'); this.doc.head.appendChild(el); }
    el.textContent = JSON.stringify(data);
  }
}
