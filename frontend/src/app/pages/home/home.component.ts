import { LiveService } from '../../core/services/live.service';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { SITE } from '../../core/site.config';
import { TranslatePipe } from '../../core/i18n/t.pipe';
import { CategoryNode, Product } from '../../core/models';
import { CategoryService } from '../../core/services/category.service';
import { HomeProducts, ProductService } from '../../core/services/product.service';
import { StoreSettingsService } from '../../core/services/store-settings.service';
import { CategoryLinkPipe } from '../../shared/category-link';
import { SeoService } from '../../shared/seo.service';
import { ProductTileComponent } from '../../shared/product-tile.component';
import { RecentlyViewedService } from '../../shared/recently-viewed.service';

/** One photo in the hero: a product with its price, or a whole category. */
interface Scene { key: string; image?: string; title: string; product?: Product; category?: CategoryNode; }

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [RouterLink, CurrencyPipe, TranslatePipe, ProductTileComponent, CategoryLinkPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.component.html',
  styleUrl: './home.component.css'
})
export class HomeComponent {
  private ps = inject(ProductService);
  private live = inject(LiveService);
  private store = inject(StoreSettingsService);
  readonly settings = this.store.settings;
  readonly recent = inject(RecentlyViewedService).items;
  readonly returnDays = SITE.returnDays;

  readonly home = signal<HomeProducts | null>(null);
  readonly failed = signal(false);
  /** Arrived here by deleting the account. */
  readonly goodbye = !!inject(Router).getCurrentNavigation()?.extras.state?.['goodbye'];
  readonly categories = signal<CategoryNode[]>([]);
  /** What the shopper is making room for; null shows a mix from the whole store. */
  readonly chosen = signal<CategoryNode | null>(null);
  readonly moved = signal(false);
  private byCategory = signal<Record<string, Product[]>>({});
  private broken = signal<ReadonlySet<string>>(new Set());

  /** Three photos: a mix of picks, or the chosen category followed by two of its products. */
  readonly scenes = computed<Scene[]>(() => {
    const c = this.chosen(), bad = this.broken();
    const usable = (list: Product[], taken: string[] = []) => {
      const seen = new Set(taken);
      return list.filter(p => { const u = p.primaryImageUrl; if (!u || bad.has(u) || seen.has(u)) return false; seen.add(u); return true; });
    };
    const scene = (p: Product): Scene => ({ key: p.id, image: p.primaryImageUrl, title: p.name, product: this.live.current(p) });
    if (!c) return usable(this.home()?.picks ?? []).slice(0, 3).map(scene);
    const products = usable(this.byCategory()[c.id] ?? []);
    const cover = c.imageUrl && !bad.has(c.imageUrl) ? c.imageUrl : products[0]?.primaryImageUrl;
    // Prefer products whose photo differs from the cover.
    const rest = products.filter(p => !cover || this.photoId(p.primaryImageUrl!) !== this.photoId(cover));
    return [{ key: c.id, image: cover, title: c.name, category: c }, ...rest.slice(0, 2).map(scene)];
  });

  /** Real activity when there is enough of it, otherwise the store's own featured products. */
  readonly popular = computed(() => { const p = this.home()?.popular ?? []; return p.length >= 4 ? p : []; });
  readonly featured = computed(() => this.popular().length ? [] : this.home()?.picks ?? []);
  readonly onSale = computed(() => this.home()?.onSale ?? []);
  readonly bestOff = computed(() => Math.max(0, ...this.onSale().map(p => Math.round((1 - p.effectivePrice / p.price) * 100))));
  /** New arrivals not already shown above, one per photo. */
  readonly newest = computed(() => {
    const shown = new Set([...this.popular(), ...this.onSale()].map(p => p.id));
    const seen = new Set<string>();
    return (this.home()?.newest ?? []).filter(p => { const k = this.photoId(p.primaryImageUrl ?? p.id); if (shown.has(p.id) || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 4);
  });

  private seo = inject(SeoService);

  constructor() {
    const s = this.settings();
    this.seo.set({ path: '/' });
    const url = this.seo.absolute('/');
    this.seo.structured('ld-site', { '@graph': [
      { '@type': 'WebSite', '@id': url + '#site', url, name: s.storeName, publisher: { '@id': url + '#store' } },
      { '@type': 'OnlineStore', '@id': url + '#store', url, name: s.storeName, description: SITE.tagline, sameAs: this.store.contact().social.map(x => x.url), 
        ...(s.legalName && { legalName: s.legalName }), ...(s.address && { address: s.address }), ...(s.supportEmail && { email: s.supportEmail }), ...(s.supportPhone && { telephone: s.supportPhone }),
        ...((s.supportEmail || s.supportPhone) && { contactPoint: { '@type': 'ContactPoint', contactType: 'customer service', email: s.supportEmail || undefined, telephone: s.supportPhone || undefined, url: this.seo.absolute('/contact') } }) }
    ] });
    this.load();
    inject(CategoryService).tree().subscribe({ next: t => this.categories.set(t.filter(c => c.totalProductCount > 0)), error: () => undefined });
  }

  load() {
    this.failed.set(false);
    this.ps.home().subscribe({ next: h => this.home.set(h), error: () => { this.failed.set(true); this.seo.unavailable(); } });
  }

  choose(c: CategoryNode | null) { this.moved.set(true); this.chosen.set(c); if (c) this.prepare(c); }
  /** Fetch a category's products; also called on hover so the switch feels instant. */
  prepare(c: CategoryNode) {
    if (this.byCategory()[c.id]) return;
    this.ps.getAll({ categoryId: c.id, page: 1, pageSize: 8 }).subscribe({ next: r => this.byCategory.update(m => ({ ...m, [c.id]: r.items })), error: () => undefined });
  }

  imageFailed(url?: string) { if (url) this.broken.update(s => new Set([...s, url])); }
  scroll(rail: HTMLElement, forward: boolean) {
    const rtl = getComputedStyle(rail).direction === 'rtl';
    rail.scrollBy({ left: rail.clientWidth * .8 * (forward !== rtl ? 1 : -1), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  private photoId(url: string) { return url.split('?')[0]; }
}
