import { PhotoDirective } from '../../shared/photo.directive';
import { LiveService } from '../../core/services/live.service';
import { ChangeDetectionStrategy, Component, DestroyRef, LOCALE_ID, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, merge, shareReplay, take, tap } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { CurrencyPipe } from '@angular/common';
import { ProductService } from '../../core/services/product.service';
import { BrandService } from '../../core/services/brand.service';
import { CategoryService } from '../../core/services/category.service';
import { StoreSettingsService, moneyText } from '../../core/services/store-settings.service';
import { CategoryLinkPipe, categoryPath } from '../../shared/category-link';
import { NotFoundComponent } from '../not-found/not-found.component';
import { Brand, CategoryNode, PagedResult, Product } from '../../core/models';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { CategoryTreeComponent } from '../../shared/category-tree.component';
import { Crumb, SeoService } from '../../shared/seo.service';

const SORTS = [
  { value: '', label: 'Newest' }, { value: 'price_asc', label: 'Price: low to high' }, { value: 'price_desc', label: 'Price: high to low' }, { value: 'name', label: 'Name A–Z' }
];

@Component({
  selector: 'app-products', standalone: true,
  imports: [PhotoDirective, RouterLink, FormsModule, CurrencyPipe, BreadcrumbsComponent, CategoryTreeComponent, CategoryLinkPipe, NotFoundComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  @if (missing()) { <app-not-found /> } @else {
  <app-breadcrumbs [items]="crumbs()" />
  <section class="catalog-intro">
    <div>
      <span class="eyebrow">{{ featured() ? 'Customer favourites' : category() ? 'Collection' : 'Find your everyday' }}</span>
      <h1>{{ heading() }}</h1>
      <p>{{ category()?.description || (featured() ? 'The pieces people keep coming back for.' : 'Useful, beautiful things for home and life.') }}</p>
    </div>
    @if (result(); as r) { <span class="result-count">{{ r.totalCount }} {{ r.totalCount === 1 ? 'piece' : 'pieces' }}</span> }
  </section>

  @if (category()?.children?.length) {
    <nav class="subcats" aria-label="Subcategories">
      @for (c of category()!.children; track c.id) {
        <a [routerLink]="c.id | categoryLink:c.name" [queryParams]="{ page: null }" queryParamsHandling="merge" class="subcat">{{ c.name }}<span>{{ c.totalProductCount }}</span></a>
      }
    </nav>
  }

  <div class="catalog-layout">
    <aside class="filters surface" [class.open]="filtersOpen()" aria-label="Filters" (document:keydown.escape)="filtersOpen.set(false)">
      <div class="filters-head"><h2>Refine</h2><button type="button" class="button-quiet close-filters" (click)="filtersOpen.set(false)">Done</button></div>
      <label class="field-label" for="catalog-search">Search</label>
      <form (ngSubmit)="apply({ search: searchDraft.trim() || null })" class="search-form">
        <input id="catalog-search" name="q" [(ngModel)]="searchDraft" placeholder="What are you looking for?" class="field" type="search" />
      </form>
      <span class="field-label group-label">Category</span>
      <app-category-tree [nodes]="tree()" [selected]="categoryId()" (pick)="filtersOpen.set(false)" />
      <span class="field-label group-label">Price</span>
      <form class="price-row" (ngSubmit)="applyPrice()">
        <input class="field" type="number" min="0" name="min" [(ngModel)]="minDraft" placeholder="Min" aria-label="Minimum price" />
        <span>–</span>
        <input class="field" type="number" min="0" name="max" [(ngModel)]="maxDraft" placeholder="Max" aria-label="Maximum price" />
        <button type="submit" class="button-secondary go">Go</button>
      </form>
      @if (brands().length > 1) {
        <label class="field-label group-label" for="catalog-brand">Brand</label>
        <select id="catalog-brand" class="field" [ngModel]="brandId()" (ngModelChange)="apply({ brand: $event || null })">
          <option value="">All brands</option>@for (b of brands(); track b.id) { <option [value]="b.id">{{ b.name }}</option> }
        </select>
      }
      <label class="check-row"><input type="checkbox" [checked]="available()" (change)="apply({ available: available() ? null : 'true' })" /> In stock only</label>
      <label class="check-row"><input type="checkbox" [checked]="featured()" (change)="apply({ featured: featured() ? null : 'true' })" /> Featured only</label>
      @if (activeFilters().length) { <button type="button" class="button-quiet clear-button" (click)="clearAll()">Clear all filters</button> }
      <div class="show-results"><button type="button" class="button-primary" (click)="filtersOpen.set(false)">{{ loading() || !result() ? 'Show results' : result()!.totalCount === 1 ? 'Show 1 piece' : 'Show ' + result()!.totalCount + ' pieces' }}</button></div>
    </aside>

    <section class="catalog-results" aria-live="polite">
      <div class="results-toolbar">
        <button type="button" class="button-secondary filter-toggle" (click)="filtersOpen.set(true)">Filters @if (activeFilters().length) { <span class="dot">{{ activeFilters().length }}</span> }</button>
        <div class="chips">
          @for (f of activeFilters(); track f.key) {
            <button type="button" class="chip" (click)="apply(f.clear)" [attr.aria-label]="'Remove filter ' + f.label">{{ f.label }} <span aria-hidden="true">×</span></button>
          }
        </div>
        <label class="sort">Sort
          <select class="field" [ngModel]="sort()" (ngModelChange)="apply({ sort: $event || null })" aria-label="Sort products">
            @for (s of sorts; track s.value) { <option [value]="s.value">{{ !s.value && search() ? 'Best match' : s.label }}</option> }
          </select>
        </label>
      </div>

      @if (loading()) {
        <div class="product-grid">@for (i of [1,2,3,4,5,6]; track i) { <div class="card-skeleton"><div></div><span></span><span class="short"></span></div> }</div>
      } @else if (error()) {
        <div class="empty-state"><p>{{ error() }}</p><button class="button-secondary" (click)="retry()">Try again</button></div>
      } @else if (result()?.items?.length) {
        @if (result()!.shownFor; as other) { <p class="instead" role="status">Nothing matches “{{ search() }}”. Showing <strong>{{ other }}</strong> instead.</p> }
        <div class="product-grid">
          @for (p of items(); track p.id) {
            <a [routerLink]="['/products', p.slug]" class="product-card">
              <div class="product-image-wrap">
                @if (p.stockQuantity <= 0) { <span class="product-badge muted-badge">Sold out</span> }
                @else if (p.discountPrice && p.discountPrice < p.price) { <span class="product-badge sale-badge">−{{ off(p) }}%</span> }
                @else if (p.isFeatured) { <span class="product-badge">Featured</span> }
                <img [photo]="p.primaryImageUrl" [alt]="p.name" class="product-image" [attr.loading]="$index < 4 ? 'eager' : 'lazy'" />
              </div>
              <div class="product-title">{{ p.name }}</div>
              @if (p.categoryName) { <div class="product-meta">{{ p.categoryName }}</div> }
              <div class="product-price">@if (p.priceVaries) { From&ngsp; }{{ p.effectivePrice | currency }}@if (p.discountPrice && p.discountPrice < p.price) { <span class="product-price-old">{{ p.price | currency }}</span> }</div>
            </a>
          }
        </div>
        @if (result()!.totalPages > 1) {
          <nav class="pagination" aria-label="Pages">
            @if (page() > 1) { <a [routerLink]="[]" [queryParams]="{ page: page() > 2 ? page() - 1 : null }" queryParamsHandling="merge" (click)="toTop()" rel="prev" class="button-secondary">← Previous</a> }
            <span>Page {{ page() }} of {{ result()!.totalPages }}</span>
            @if (page() < result()!.totalPages) { <a [routerLink]="[]" [queryParams]="{ page: page() + 1 }" queryParamsHandling="merge" (click)="toTop()" rel="next" class="button-secondary">Next →</a> }
          </nav>
        }
      } @else {
        <div class="empty-state"><h3>No pieces found</h3><p>Try another search or remove a filter to see more.</p><button (click)="clearAll()" class="button-secondary">See all products</button></div>
      }
    </section>
  </div>
  @if (filtersOpen()) { <button type="button" class="filters-scrim" aria-label="Close filters" (click)="filtersOpen.set(false)"></button> }
  }
  `,
  styles: [`
    .catalog-intro{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;padding:4px 0 24px}.catalog-intro h1{margin:7px 0 5px}.catalog-intro p{color:var(--muted);margin:0;max-width:560px}.result-count{font-size:12px;color:var(--muted);padding-bottom:5px;white-space:nowrap}
    .subcats{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 24px}.subcat{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 14px;border:1px solid var(--line);border-radius:17px;background:#fff;font-size:12.5px;transition:border-color .2s,color .2s}.subcat:hover{border-color:var(--brand);color:var(--brand)}.subcat span{color:var(--muted);font-size:11px}
    .catalog-layout{display:grid;grid-template-columns:250px 1fr;gap:32px;align-items:start}
    .filters{padding:20px;}.filters-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}.filters h2{font-size:16px;margin:0}.close-filters{display:none;min-height:0;padding:0}
    .group-label{margin-top:20px !important}.search-form .field{min-height:40px}
    .price-row{display:grid;grid-template-columns:1fr auto 1fr auto;align-items:center;gap:6px}.price-row .field{min-height:38px;padding:6px 8px}.price-row span{color:var(--muted)}.go{min-height:38px;padding:0 10px}
    .check-row{display:flex;align-items:center;gap:8px;margin-top:18px;font-size:13px;cursor:pointer}.check-row input{accent-color:var(--brand);width:16px;height:16px}
    .clear-button{width:100%;margin-top:14px}
    .results-toolbar{display:flex;align-items:center;gap:12px;margin-bottom:18px;flex-wrap:wrap}.chips{flex:1;display:flex;flex-wrap:wrap;gap:6px}.chip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border:1px solid var(--line);border-radius:15px;background:#fff;font-size:12px;color:var(--ink)}.chip:hover{border-color:var(--danger);color:var(--danger)}
    .instead{margin:0 0 18px;padding:12px 16px;border-radius:12px;background:var(--accent);font-size:14px}.sort{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted)}.sort .field{min-height:36px;width:auto;padding:6px 10px}
    .filter-toggle{display:none;min-height:36px}.dot{display:inline-grid;place-items:center;min-width:18px;height:18px;margin-left:4px;border-radius:9px;background:var(--brand);color:#fff;font-size:10px}
    .sale-badge{background:#b5523f !important;color:#fff !important}.muted-badge{background:#e9e8e2 !important;color:#666b63 !important}
    .card-skeleton div{aspect-ratio:1/1.08;border-radius:7px;background:linear-gradient(90deg,#eeede8 25%,#f6f5f1 50%,#eeede8 75%);background-size:200% 100%;animation:sh 1.3s infinite}.card-skeleton span{display:block;height:12px;margin-top:12px;border-radius:6px;background:#eeede8;width:70%}.card-skeleton span.short{width:35%}@keyframes sh{to{background-position:-200% 0}}
    .pagination{display:flex;justify-content:center;align-items:center;gap:18px;margin-top:34px}.pagination span{font-size:12px;color:var(--muted)}
    .filters-scrim,.show-results{display:none}
    @media(max-width:860px){
      .catalog-layout{grid-template-columns:1fr;gap:0}.filter-toggle{display:inline-flex}
      .filters{position:fixed;z-index:70;left:0;top:0;bottom:0;width:min(320px,88vw);overflow:auto;border-radius:0;transform:translateX(-105%);transition:transform .25s ease;box-shadow:0 0 40px rgba(0,0,0,.15)}.filters:not(.open){visibility:hidden;transition:transform .25s ease,visibility 0s .25s}.filters.open{transform:none}.close-filters{display:inline-flex}
      .filters-scrim{display:block;position:fixed;inset:0;z-index:65;border:0;background:rgba(18,26,20,.4)}
      .catalog-intro{padding-top:0;padding-bottom:16px}.result-count{display:none}
      .subcats{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -16px 14px;padding-inline:16px}.subcat{flex:none;height:40px;border-radius:20px;font-size:14px}.subcat span{font-size:12.5px}
      .results-toolbar{position:sticky;z-index:15;top:60px;display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 -16px 12px;padding:8px 16px;background:rgba(251,250,247,.96);backdrop-filter:blur(14px)}
      .filter-toggle{width:100%}.sort{font-size:0;gap:0}.sort .field{width:100%;min-height:44px}
      .chips{grid-column:1/-1;grid-row:2;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}.chips:empty,.chips:not(:has(.chip)){display:none}.chip{flex:none;height:38px;padding:0 14px;border-radius:19px;font-size:13.5px}.dot{font-size:12px}
      .filters{display:flex;flex-direction:column;width:min(360px,90vw);padding:0 18px;overscroll-behavior:contain}.filters>*{flex:none}
      .filters-head{position:sticky;top:0;z-index:1;margin:0 -18px 14px;padding:10px 18px;border-bottom:1px solid var(--line);background:#fff}.close-filters{min-height:44px;padding-inline:10px;margin-right:-10px}
      .field-label{font-size:13.5px}.price-row .field,.search-form .field,.go{min-height:46px}.check-row{min-height:44px;margin-top:6px;font-size:15px}.check-row input{width:20px;height:20px}
      .show-results{position:sticky;bottom:0;display:block;margin:auto -18px 0;padding:12px 18px calc(12px + env(safe-area-inset-bottom));border-top:1px solid var(--line);background:#fff}.show-results button{width:100%;min-height:50px!important}
      .pagination{gap:12px}.pagination span{font-size:13.5px}
    }
    @media(max-width:480px){.results-toolbar{margin-inline:-14px;padding-inline:14px}.subcats{margin-inline:-14px;padding-inline:14px}}
  `]
})
export class ProductsComponent implements OnInit {
  constructor() { inject(LiveService).on(['catalog'], inject(DestroyRef), () => { if (this.result()) this.load(true); }); }
  private ps = inject(ProductService);
  private live = inject(LiveService);
  /** The page's products with the price and stock of this moment. */
  readonly items = computed(() => (this.result()?.items ?? []).map(p => this.live.current(p)));
  private cs = inject(CategoryService);
  private brandApi = inject(BrandService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private seo = inject(SeoService);
  private destroyRef = inject(DestroyRef);
  private storeSettings = inject(StoreSettingsService);
  private locale = inject(LOCALE_ID);
  private money = (v: number) => moneyText(v, this.storeSettings.settings().currency, this.locale);

  readonly sorts = SORTS;
  result = signal<PagedResult<Product> | null>(null);
  tree = signal<CategoryNode[]>([]);
  loading = signal(true);
  error = signal('');
  filtersOpen = signal(false);
  /** The address names a category that doesn't exist. */
  missing = signal(false);

  // State comes from the URL so filters are shareable and survive back/forward.
  search = signal(''); categoryId = signal(''); sort = signal(''); featured = signal(false); min = signal<number | null>(null); max = signal<number | null>(null); page = signal(1);
  brandId = signal(''); available = signal(false); brands = signal<Brand[]>([]);
  searchDraft = ''; minDraft: number | null = null; maxDraft: number | null = null;
  readonly pageSize = 12;

  private index = computed(() => {
    const map = new Map<string, CategoryNode>();
    const walk = (list: CategoryNode[]) => list.forEach(n => { map.set(n.id, n); walk(n.children); });
    walk(this.tree());
    return map;
  });
  category = computed(() => this.index().get(this.categoryId()) ?? null);
  categoryPath = computed(() => {
    const out: CategoryNode[] = [];
    for (let n = this.category(); n; n = n.parentCategoryId ? this.index().get(n.parentCategoryId) ?? null : null) out.unshift(n);
    return out;
  });
  heading = computed(() => this.search() ? `Results for “${this.search()}”` : this.category()?.name ?? (this.featured() ? 'Featured' : 'Shop the collection'));
  crumbs = computed<Crumb[]>(() => {
    const base: Crumb[] = [{ label: 'Shop', link: '/products' }];
    const path = this.categoryPath().map(n => ({ label: n.name, link: categoryPath(n.id, n.name) }) as Crumb);
    if (this.featured()) base.push({ label: 'Featured', link: '/products', queryParams: { featured: true } });
    const all = [...base, ...path];
    if (this.search()) all.push({ label: `“${this.search()}”` });
    return all;
  });
  activeFilters = computed(() => {
    const f: { key: string; label: string; clear: Record<string, null> }[] = [];
    if (this.search()) f.push({ key: 'q', label: `“${this.search()}”`, clear: { search: null } });
    if (this.category()) f.push({ key: 'c', label: this.category()!.name, clear: { category: null } });
    if (this.min() !== null || this.max() !== null) f.push({ key: 'p', label: `${this.min() !== null ? this.money(this.min()!) : 'Any'} – ${this.max() !== null ? this.money(this.max()!) : 'any'}`, clear: { min: null, max: null } as Record<string, null> });
    if (this.brandId()) f.push({ key: 'b', label: this.brands().find(b => b.id === this.brandId())?.name ?? 'Brand', clear: { brand: null } });
    if (this.available()) f.push({ key: 's', label: 'In stock', clear: { available: null } });
    if (this.featured()) f.push({ key: 'f', label: 'Featured', clear: { featured: null } });
    return f;
  });

  private tree$ = this.cs.tree().pipe(tap(t => this.tree.set(t)), shareReplay(1));
  private shown = '';

  ngOnInit() {
    this.tree$.subscribe({ error: () => undefined });
    this.brandApi.getAll({ pageSize: 100 }).subscribe({ next: r => this.brands.set(r.items.filter(b => b.isActive !== false).sort((a, b) => a.name.localeCompare(b.name))), error: () => undefined });
    // The path and the filters can change together; read both once per navigation.
    merge(this.route.paramMap, this.route.queryParamMap).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.show());
  }

  private show() {
    const { paramMap, queryParamMap: q } = this.route.snapshot;
    const slug = paramMap.get('category'), legacyId = q.get('category');
    const key = JSON.stringify([slug, q.keys.map(k => [k, q.get(k)])]);
    if (key === this.shown) return;
    this.shown = key;
    this.request?.unsubscribe();
    const num = (k: string) => { const v = q.get(k); return v !== null && v !== '' && !isNaN(+v) ? +v : null; };
    this.search.set(q.get('search') ?? ''); this.searchDraft = this.search();
    this.sort.set(q.get('sort') ?? '');
    this.featured.set(q.get('featured') === 'true');
    // Anything but an id would make the API reject the whole list.
    const brand = q.get('brand') ?? '';
    this.brandId.set(/^[\da-f-]{36}$/i.test(brand) ? brand : ''); this.available.set(q.get('available') === 'true');
    this.min.set(num('min')); this.max.set(num('max')); this.minDraft = this.min(); this.maxDraft = this.max();
    this.page.set(Math.max(1, Math.floor(num('page') ?? 1)));
    this.missing.set(false);
    if (!slug && !legacyId) { this.categoryId.set(''); this.load(); return; }

    this.loading.set(true); this.error.set('');
    this.tree$.pipe(take(1)).subscribe({
      next: () => {
        if (key !== this.shown) return; // the shopper has already moved on
        const wanted = (legacyId ?? slug!.slice(-8)).replace(/-/g, '').toLowerCase();
        const found = wanted.length >= 8 ? [...this.index().values()].find(c => c.id.replace(/-/g, '').startsWith(wanted)) : undefined;
        if (!found) { this.categoryId.set(''); this.missing.set(true); this.loading.set(false); return; }
        // Old "?category=" links and renamed categories go to the current address for good.
        const address = categoryPath(found.id, found.name);
        if (legacyId || address !== `/category/${slug}`) { this.seo.moved(); this.router.navigate([address], { queryParams: { category: null }, queryParamsHandling: 'merge', replaceUrl: true }); return; }
        this.categoryId.set(found.id);
        this.load();
      },
      error: () => { this.error.set('We couldn’t load products right now.'); this.loading.set(false); this.seo.unavailable(); this.shown = ''; this.tree$ = this.cs.tree().pipe(tap(t => this.tree.set(t)), shareReplay(1)); }
    });
  }
  retry() { if (this.shown) this.load(); else this.show(); }

  /** Merge a change into the URL; any filter change goes back to page 1. */
  apply({ category, ...change }: Record<string, unknown>) {
    this.filtersOpen.set(false);
    // The category is part of the address; null leaves it for the whole shop.
    this.router.navigate(category === null ? ['/products'] : [], { queryParams: { ...change, page: null }, queryParamsHandling: 'merge' });
  }
  applyPrice() {
    const min = this.minDraft === null || (this.minDraft as unknown) === '' ? null : Math.max(0, +this.minDraft);
    let max = this.maxDraft === null || (this.maxDraft as unknown) === '' ? null : Math.max(0, +this.maxDraft);
    if (min !== null && max !== null && max < min) max = min;
    this.apply({ min, max });
  }
  clearAll() { this.filtersOpen.set(false); this.router.navigate(['/products']); }
  toTop() { scrollTo({ top: 0, behavior: 'smooth' }); }
  off(p: Product) { return Math.round((1 - p.effectivePrice / p.price) * 100); }

  private request?: Subscription;
  load(quiet = false) {
    this.request?.unsubscribe(); // a slow answer to an earlier choice must not replace the latest one
    if (quiet && this.loading()) quiet = false;
    if (!quiet) { this.loading.set(true); this.error.set(''); }
    this.request = this.ps.getAll({ page: this.page(), pageSize: this.pageSize, search: this.search(), categoryId: this.categoryId(), brandId: this.brandId(), stock: this.available() ? 'available' : '', featured: this.featured() || undefined, sort: this.sort(), minPrice: this.min(), maxPrice: this.max() }).subscribe({
      next: r => { this.result.set(r); this.loading.set(false); this.updateSeo(); },
      error: () => { if (quiet) return; this.error.set('We couldn’t load products right now.'); this.loading.set(false); this.seo.unavailable(); }
    });
  }

  private updateSeo() {
    const c = this.category(), r = this.result(), store = this.storeSettings.settings().storeName;
    const base = c ? categoryPath(c.id, c.name) : '/products';
    // Search engines list each category and page once. Price and sort variations point to the plain page; searches and empty pages stay out.
    const params = new URLSearchParams();
    if (this.featured()) params.set('featured', 'true');
    if (this.page() > 1) params.set('page', String(this.page()));
    const name = c?.name ?? (this.featured() ? 'Featured' : 'Shop all products');
    const count = r?.totalCount ? `${r.totalCount} ${r.totalCount === 1 ? 'product' : 'products'}` : 'our products';
    this.seo.set({
      title: this.search() ? `Search: ${this.search()}` : this.page() > 1 ? `${name} – page ${this.page()}` : name,
      description: (c?.description?.length ?? 0) >= 60 ? c!.description : (c ? `Shop ${c.name} at ${store}: compare prices and see what’s in stock across ${count}.` : `Browse ${count} at ${store}, with clear prices and up-to-date stock.`),
      image: c?.imageUrl ?? r?.items[0]?.primaryImageUrl,
      path: params.size ? `${base}?${params}` : base,
      noindex: !!this.search() || r?.items.length === 0
    });
    // Tells search engines and AI assistants which products this page lists.
    this.seo.structured('ld-list', this.search() || !r?.items.length ? null : {
      '@type': 'CollectionPage', name, url: this.seo.absolute(params.size ? `${base}?${params}` : base), description: c?.description || undefined,
      mainEntity: { '@type': 'ItemList', numberOfItems: r.totalCount, itemListElement: r.items.map((p, i) => ({ '@type': 'ListItem', position: (this.page() - 1) * this.pageSize + i + 1, name: p.name, url: this.seo.absolute(`/products/${p.slug}`) })) }
    });
  }
}
