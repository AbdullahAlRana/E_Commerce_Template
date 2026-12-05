import { Injectable, signal } from '@angular/core';
import { Product } from '../core/models';

export interface ViewedProduct { id: string; slug: string; name: string; image?: string; price: number; oldPrice?: number; }
const KEY = 'everyday.recentlyViewed';
const MAX = 12;

/** Products the shopper looked at recently, kept on this device only. */
@Injectable({ providedIn: 'root' })
export class RecentlyViewedService {
  readonly items = signal<ViewedProduct[]>(this.read());

  add(p: Product) {
    const entry: ViewedProduct = { id: p.id, slug: p.slug, name: p.name, image: p.primaryImageUrl, price: p.effectivePrice, oldPrice: p.discountPrice && p.discountPrice < p.price ? p.price : undefined };
    const list = [entry, ...this.items().filter(x => x.id !== p.id)].slice(0, MAX);
    this.items.set(list);
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage full or blocked */ }
  }
  others(excludeId: string) { return this.items().filter(x => x.id !== excludeId); }
  othersThan(slug: string) { return this.items().filter(x => x.slug !== slug); }
  clear() { this.items.set([]); localStorage.removeItem(KEY); }

  private read(): ViewedProduct[] {
    try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter(x => x && x.slug).slice(0, MAX) : []; } catch { return []; }
  }
}
