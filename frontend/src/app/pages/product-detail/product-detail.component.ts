import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, LOCALE_ID, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { CurrencyPipe, DatePipe, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ProductService } from '../../core/services/product.service';
import { CartService } from '../../core/services/cart.service';
import { ReviewService } from '../../core/services/review.service';
import { WishlistService } from '../../core/services/wishlist.service';
import { AuthService } from '../../core/services/auth.service';
import { Product, ProductVariant, Review } from '../../core/models';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { RichContentComponent, excerpt } from '../../shared/rich-content.component';
import { Crumb, SeoService } from '../../shared/seo.service';
import { RecentlyViewedService, ViewedProduct } from '../../shared/recently-viewed.service';
import { CategoryLinkPipe, categoryPath } from '../../shared/category-link';
import { StoreSettingsService, moneyText } from '../../core/services/store-settings.service';
import { ProductInsightsService } from '../../core/services/product-insights.service';
import { LiveService } from '../../core/services/live.service';
import { ChatService } from '../../core/services/chat.service';
import { BagSuggestionsComponent } from '../../shared/bag-suggestions.component';
import { Subscription, merge, filter, map } from 'rxjs';
import { ProductInsightsComponent } from './product-insights.component';
import { ProductQuestionsComponent } from './product-questions.component';
import { StockAlertComponent } from './stock-alert.component';
import { ProductTileComponent } from '../../shared/product-tile.component';
import { PhotoDirective, photo } from '../../shared/photo.directive';
import { SITE } from '../../core/site.config';


@Component({
  selector: 'app-product-detail',
  standalone: true,
  imports: [PhotoDirective, RouterLink, CurrencyPipe, DatePipe, FormsModule, BreadcrumbsComponent, RichContentComponent, ProductInsightsComponent, ProductTileComponent, CategoryLinkPipe, StockAlertComponent, ProductQuestionsComponent, BagSuggestionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './product-detail.component.html',
  styleUrl: './product-detail.component.css'
})
export class ProductDetailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private ps = inject(ProductService);
  private cart = inject(CartService);
  private rs = inject(ReviewService);
  private ws = inject(WishlistService);
  private seo = inject(SeoService);
  private recentlyViewed = inject(RecentlyViewedService);
  private doc = inject(DOCUMENT);
  private destroyRef = inject(DestroyRef);
  private storeSettings = inject(StoreSettingsService);
  private locale = inject(LOCALE_ID);
  private insights = inject(ProductInsightsService);
  auth = inject(AuthService);

  readonly returnDays = SITE.returnDays;
  private live = inject(LiveService);
  readonly chat = inject(ChatService);
  private loaded = signal<Product | null>(null);
  /** The product with the price and stock of this moment. */
  readonly product = computed(() => { const p = this.loaded(); return p && this.live.current(p); });
  readonly productIds = computed(() => { const p = this.loaded(); return p ? [p.id] : []; });
  loading = signal(true);
  notFound = signal(false);
  failed = signal(false);
  crumbs = signal<Crumb[]>([{ label: 'Shop', link: '/products' }]);
  related = signal<Product[]>([]);
  recent = signal<ViewedProduct[]>([]);

  /** People with this page open right now, this shopper included. Null until known, or when the store can't be reached. */
  viewers = signal<number | null>(null);
  viewersText = computed(() => {
    const n = this.viewers();
    if (n === null) return '';
    if (n === 0) return this.auth.isStaff ? 'No shoppers are viewing this right now' : '';
    return n === 1 ? '1 person is viewing this right now' : `${n.toLocaleString(this.locale)} people are viewing this right now`;
  });

  // gallery
  active = signal(0);
  private viewer = viewChild<ElementRef<HTMLDialogElement>>('viewer');
  private broken = signal<ReadonlySet<string>>(new Set());
  private touchX = 0;
  readonly thumb = photo;
  /** Primary photo first. Photos that don't load are left out; with none left the page shows the product's initial. */
  images = computed(() => {
    const p = this.product();
    const list = [...(p?.images ?? [])].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder).map(i => i.url);
    for (const v of p?.variants ?? []) if (v.imageUrl) list.push(v.imageUrl);
    return [...new Set(list)].filter(u => !this.broken().has(u));
  });

  // options
  first = signal(''); second = signal(''); missing = signal(false);
  /** Every option in the order staff put them, with whether any of it is left (given what is already chosen). */
  options = computed(() => {
    const p = this.product(), list = p?.variants ?? []; if (!p || !list.length) return [];
    const group = (name: string | null | undefined, of: (v: ProductVariant) => string, chosen: string, set: (v: string) => void, fits: (v: ProductVariant) => boolean) =>
      name ? [{ name, chosen, set, values: [...new Set(list.map(of))].map(value => ({ value, left: list.some(v => of(v) === value && fits(v) && v.stockQuantity > 0) })) }] : [];
    return [
      ...group(p.option1Name, v => v.option1, this.first(), v => this.first.set(v), v => !this.second() || v.option2 === this.second()),
      ...group(p.option2Name, v => v.option2, this.second(), v => this.second.set(v), v => !this.first() || v.option1 === this.first())
    ];
  });
  variant = computed(() => { const p = this.product(); return p?.variants?.find(v => v.option1 === this.first() && (!p.option2Name || v.option2 === this.second())) ?? null; });
  /** Both chosen, but this combination isn't made. */
  noSuch = computed(() => { const o = this.options(); return !!o.length && o.every(g => g.chosen) && !this.variant(); });
  unitPrice = computed(() => (this.product()?.effectivePrice ?? 0) + (this.variant()?.priceExtra ?? 0));
  oldPrice = computed(() => (this.product()?.price ?? 0) + (this.variant()?.priceExtra ?? 0));
  left = computed(() => this.noSuch() ? 0 : this.variant()?.stockQuantity ?? this.product()?.stockQuantity ?? 0);
  choose(group: { set: (v: string) => void }, value: string) {
    group.set(value); this.missing.set(false); this.message.set(null); this.added.set(false);
    const url = this.variant()?.imageUrl ?? this.product()?.variants?.find(v => (v.option1 === value || v.option2 === value) && v.imageUrl)?.imageUrl;
    const i = url ? this.images().indexOf(url) : -1; if (i >= 0) this.active.set(i);
  }

  // purchase
  qty = signal(1);
  adding = signal(false);
  added = signal(false);
  saved = signal(false);
  message = signal<{ text: string; error: boolean } | null>(null);
  onSale = computed(() => { const p = this.product(); return !!p?.discountPrice && p.discountPrice < p.price; });
  savings = computed(() => { const p = this.product(); return p && this.onSale() ? { amount: p.price - p.effectivePrice, pct: Math.round((1 - this.unitPrice() / this.oldPrice()) * 100) } : null; });
  stock = computed(() => {
    const q = this.left();
    if (this.noSuch()) return { tone: 'out', label: 'Not available', note: 'We don’t have this combination. Try another one.' };
    if (this.options().length && !this.variant() && q > 0) return { tone: 'in', label: 'In stock', note: 'Choose an option to see how many are left.' };
    if (q <= 0) return { tone: 'out', label: 'Out of stock', note: 'Leave your email and we’ll tell you when it’s back.' };
    if (q <= 5) return { tone: 'low', label: `Only ${q} left`, note: 'Ships within 1–2 business days.' };
    return { tone: 'in', label: 'In stock', note: 'Ships within 1–2 business days.' };
  });
  /** How far the bag (plus this item) is from free delivery, per Studio → Settings. Null when free delivery is off. */
  freeShipping = computed(() => {
    const p = this.product(); if (!p) return null;
    const threshold = this.storeSettings.settings().freeShippingThreshold; if (threshold == null || this.storeSettings.settings().deliveryByArea) return null;
    const bag = Math.round((this.cartTotal() + (this.added() ? 0 : this.unitPrice() * this.qty())) * 100) / 100;
    // Same rule as checkout: the bag has to be over the threshold, not equal to it.
    return bag > threshold ? { done: true, already: this.cartTotal() > threshold || !this.cartTotal(), remaining: 0, pct: 100 } : { done: false, already: false, remaining: Math.max(0.01, threshold - bag), pct: Math.round(bag / threshold * 100) };
  });
  private money0 = (v: number) => moneyText(v, this.storeSettings.settings().currency, this.locale);
  /** Delivery tab copy, from the store's delivery settings. */
  deliveryTab = computed(() => {
    const s = this.storeSettings.settings();
    const charge = s.deliveryByArea ? 'What delivery costs and how long it takes depends on your area; checkout shows both before you order.'
      : s.freeShippingThreshold != null
      ? `Delivery is free on orders over ${this.money0(s.freeShippingThreshold)}; otherwise a flat ${this.money0(s.shippingFlatRate)} applies.`
      : `Delivery is a flat ${this.money0(s.shippingFlatRate)} per order.`;
    return `Orders ship within 1–2 business days with tracking. ${charge} You’ll get an email when your order ships.`;
  });
  private cartTotal = signal(0);

  // reviews
  reviews = signal<Review[]>([]);
  reviewSort = signal<'newest' | 'highest' | 'lowest'>('newest');
  sortedReviews = computed(() => {
    const list = [...this.reviews()];
    const s = this.reviewSort();
    return list.sort((a, b) => s === 'highest' ? b.rating - a.rating : s === 'lowest' ? a.rating - b.rating : +new Date(b.createdAt) - +new Date(a.createdAt));
  });
  ratingSummary = computed(() => {
    const r = this.reviews(); const total = r.length;
    const avg = total ? r.reduce((a, x) => a + x.rating, 0) / total : 0;
    return { avg, total, bars: [5, 4, 3, 2, 1].map(star => { const n = r.filter(x => x.rating === star).length; return { star, n, pct: total ? Math.round(n / total * 100) : 0 }; }) };
  });
  newRating = signal(0);
  hoverRating = signal(0);
  newComment = signal('');
  reviewing = signal(false);
  reviewMessage = signal<{ text: string; error: boolean } | null>(null);
  alreadyReviewed = computed(() => !!this.auth.user() && this.reviews().some(r => r.userId === this.auth.user()!.id));

  // mobile sticky bar
  private buyBox = viewChild<ElementRef<HTMLElement>>('buyBox');
  showSticky = signal(false);
  private observer?: IntersectionObserver;

  constructor() {
    // Watch the buy button once it is rendered (it appears after the product loads).
    effect(() => this.watchBuyBox(this.buyBox()?.nativeElement));
    // Count this page as open for as long as the product is on screen.
    effect(onCleanup => {
      const p = this.loaded();
      if (!p?.isActive) return;
      const sub = merge(this.insights.watch(p.id), this.live.viewers$.pipe(filter(v => v.productId === p.id), map(v => v.viewers))).subscribe(n => this.viewers.set(n));
      sub.add(this.live.feedback$.pipe(filter(id => id === p.id)).subscribe(() => this.rs.byProduct(p.id).subscribe({ next: r => this.reviews.set(r), error: () => undefined })));
      this.live.watchProduct(p.id);
      onCleanup(() => { sub.unsubscribe(); this.live.watchProduct(null); this.viewers.set(null); });
    });
    // Somebody else bought some: never keep more selected than there are.
    effect(() => { const left = this.left(); if (left > 0 && this.qty() > left) this.qty.set(left); });
  }

  ngOnInit() {
    // Links in review reminders carry the chosen number of stars.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(q => { const n = Number(q.get('rate')); if (n >= 1 && n <= 5) this.wantedRating = Math.round(n); });
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => this.load(params.get('slug')!));
    this.cart.cart$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(c => this.cartTotal.set(c?.subTotal ?? 0));
    this.destroyRef.onDestroy(() => { this.observer?.disconnect(); this.loads.unsubscribe(); });
  }

  private wantedRating = 0;
  askInChat() { const p = this.product(); if (p) this.chat.show({ productId: p.id, label: p.name }); }
  retry() { this.load(this.route.snapshot.paramMap.get('slug')!); }
  /** Everything asked for the product on screen; opening another one drops what is still on its way. */
  private loads = new Subscription();
  private load(slug: string) {
    this.loads.unsubscribe(); const loads = this.loads = new Subscription();
    this.loading.set(true); this.notFound.set(false); this.failed.set(false); this.loaded.set(null); this.related.set([]); this.reviews.set([]);
    this.first.set(''); this.second.set(''); this.missing.set(false);
    this.active.set(0); this.qty.set(1); this.added.set(false); this.message.set(null);
    this.newRating.set(0); this.newComment.set(''); this.reviewMessage.set(null);
    this.recent.set(this.recentlyViewed.othersThan(slug).slice(0, 8));
    loads.add(this.ps.getBySlug(slug).subscribe({
      next: p => {
        // Renamed since this link was made: go to the current address, and tell search engines to do the same.
        if (p.slug !== slug) { this.seo.moved(); this.router.navigate(['/products', p.slug], { replaceUrl: true, queryParamsHandling: 'preserve' }); return; }
        this.recent.set(this.recentlyViewed.others(p.id).slice(0, 8));
        loads.add(this.rs.byProduct(p.id).subscribe({ next: r => { this.reviews.set(r); this.structuredData(p); if (this.wantedRating) { this.newRating.set(this.wantedRating); this.wantedRating = 0; setTimeout(() => this.scrollToReviews(), 300); } }, error: () => this.reviews.set([]) }));
        if (this.auth.isLoggedIn) loads.add(this.ws.get().subscribe({ next: ids => this.saved.set(ids.includes(p.id)), error: () => undefined }));
        // Nothing to decide when there is one choice; a link from the bag or an email names the option.
        const wanted = p.variants?.length === 1 ? p.variants[0] : p.variants?.find(v => v.id === this.route.snapshot.queryParamMap.get('option'));
        if (wanted) { this.first.set(wanted.option1); this.second.set(wanted.option2); }
        this.loaded.set(p); this.loading.set(false);
        this.crumbs.set([{ label: 'Shop', link: '/products' }, ...(p.categoryPath ?? []).map(c => ({ label: c.name, link: categoryPath(c.id, c.name) })), { label: p.name }]);
        const by = p.brandName && !p.name.toLowerCase().includes(p.brandName.toLowerCase()) ? ` by ${p.brandName}` : '';
        const category = p.categoryName ? ` in ${p.categoryName}` : '';
        this.seo.set({ title: p.name + by, description: excerpt(p.description, this.doc) || `Shop ${p.name}${by}${category}. ${this.deliveryTab()}`, image: p.primaryImageUrl, path: `/products/${p.slug}`, type: 'product', noindex: !p.isActive });
        if (p.isActive) this.recentlyViewed.add(p);
        loads.add(this.ps.related(p.id, 8).subscribe({ next: r => this.related.set(r), error: () => this.related.set([]) }));
        this.structuredData(p);
      },
      error: e => {
        this.loading.set(false);
        if (e?.status === 404) { this.notFound.set(true); this.seo.set({ title: 'Product not found', noindex: true }); this.seo.notFound(); }
        else { this.failed.set(true); this.seo.unavailable(); }
      }
    }));
    this.saved.set(false);
  }

  // ---- gallery
  select(i: number) { const n = this.images().length; if (n) this.active.set((i + n) % n); }
  imageFailed(url: string) { this.broken.update(b => new Set([...b, url])); this.active.set(0); }
  touchStart(e: TouchEvent) { this.touchX = e.touches.length === 1 ? e.touches[0].clientX : NaN; }
  touchEnd(e: TouchEvent) {
    const moved = e.changedTouches[0].clientX - this.touchX;
    if (Math.abs(moved) > 45) this.select(this.active() + (moved < 0 ? 1 : -1));
  }
  openLightbox() { this.viewer()?.nativeElement.showModal(); }
  closeLightbox() { this.viewer()?.nativeElement.close(); }
  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if (!this.viewer()?.nativeElement.open) return;
    if (e.key === 'ArrowRight') this.select(this.active() + 1);
    else if (e.key === 'ArrowLeft') this.select(this.active() - 1);
  }

  // ---- purchase
  setQty(v: number) { const max = Math.max(1, Math.min(99, this.left() || 1)); this.qty.set(Math.min(max, Math.max(1, Math.round(v) || 1))); }
  addToCart(thenCheckout = false) {
    const p = this.product(); if (!p) return;
    const v = this.variant();
    if (this.options().length && !v) {
      if (this.noSuch()) return;
      this.missing.set(true); this.message.set({ text: `Choose ${this.options().filter(g => !g.chosen).map(g => g.name.toLowerCase()).join(' and ')} first.`, error: true });
      this.doc.getElementById('options')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return;
    }
    if (this.left() <= 0) return;
    this.adding.set(true); this.message.set(null);
    this.cart.add(p.id, this.qty(), v?.id).subscribe({
      next: () => {
        this.adding.set(false); this.added.set(true);
        if (thenCheckout) { this.router.navigate(['/checkout']); return; }
        this.message.set({ text: `Added ${this.qty()} × ${p.name}${v ? ` (${v.name})` : ''} to your bag.`, error: false });
        setTimeout(() => this.added.set(false), 2500);
      },
      error: err => { this.adding.set(false); this.message.set({ text: err?.error?.message || err?.message || 'We couldn’t add this item. Please try again.', error: true }); }
    });
  }
  toggleWishlist() {
    const p = this.product(); if (!p) return;
    if (!this.auth.isLoggedIn) { this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } }); return; }
    const was = this.saved(); this.saved.set(!was);
    (was ? this.ws.remove(p.id) : this.ws.add(p.id)).subscribe({
      next: () => this.message.set({ text: was ? 'Removed from your wishlist.' : 'Saved to your wishlist.', error: false }),
      error: () => { this.saved.set(was); this.message.set({ text: 'We couldn’t update your wishlist.', error: true }); }
    });
  }
  async share() {
    const p = this.product(); if (!p) return;
    const data = { title: p.name, text: `${p.name} — Everyday`, url: location.href };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(location.href); this.message.set({ text: 'Link copied to your clipboard.', error: false }); }
    } catch { /* share sheet dismissed */ }
  }

  // ---- reviews
  stars(n: number) { return Array.from({ length: 5 }, (_, i) => i < Math.round(n)); }
  submitReview() {
    const p = this.product(); if (!p) return;
    if (!this.newRating()) { this.reviewMessage.set({ text: 'Choose a star rating first.', error: true }); return; }
    this.reviewing.set(true); this.reviewMessage.set(null);
    this.rs.create({ productId: p.id, rating: this.newRating(), comment: this.newComment().trim() || null }).subscribe({
      next: r => { this.reviews.update(list => [r, ...list]); this.newComment.set(''); this.newRating.set(0); this.reviewing.set(false); this.reviewMessage.set({ text: 'Thanks for sharing your thoughts!', error: false }); },
      error: e => { this.reviewing.set(false); this.reviewMessage.set({ text: e?.status === 401 ? 'Sign in to leave a review.' : (e?.error?.message || 'We couldn’t post your review.'), error: true }); }
    });
  }
  scrollToReviews() { this.doc.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  clearRecent() { this.recentlyViewed.clear(); this.recent.set([]); }

  // ---- helpers
  private watchBuyBox(el: HTMLElement | undefined) {
    this.observer?.disconnect();
    this.showSticky.set(false);
    if (!el || typeof IntersectionObserver === 'undefined') return;
    this.observer = new IntersectionObserver(([e]) => this.showSticky.set(!e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 });
    this.observer.observe(el);
  }

  /** schema.org Product so search results can show price, stock and rating. Ratings come from real reviews only. */
  private structuredData(p: Product) {
    const s = this.ratingSummary();
    const code = p.barcode ?? '';
    const prices = (p.variants ?? []).map(v => p.effectivePrice + v.priceExtra);
    this.seo.structured('ld-product', {
      '@type': 'Product', name: p.name, sku: p.sku, image: this.images().map(u => this.seo.absolute(u)),
      description: excerpt(p.description, this.doc, 5000) || undefined, brand: p.brandName ? { '@type': 'Brand', name: p.brandName } : undefined,
      gtin: isGtin(code) ? code : undefined,
      category: (p.categoryPath ?? []).map(c => c.name).join(' > ') || undefined,
      offers: {
        ...(p.priceVaries ? { '@type': 'AggregateOffer', lowPrice: Math.min(...prices).toFixed(2), highPrice: Math.max(...prices).toFixed(2), offerCount: prices.length } : { '@type': 'Offer', price: p.effectivePrice.toFixed(2) }), priceCurrency: this.storeSettings.settings().currency, url: this.seo.absolute(`/products/${p.slug}`),
        availability: p.stockQuantity > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', itemCondition: 'https://schema.org/NewCondition'
      },
      ...(s.total ? {
        aggregateRating: { '@type': 'AggregateRating', ratingValue: s.avg.toFixed(1), reviewCount: s.total },
        review: this.reviews().slice(0, 5).map(r => ({ '@type': 'Review', author: { '@type': 'Person', name: r.userName }, datePublished: r.createdAt.slice(0, 10), reviewRating: { '@type': 'Rating', ratingValue: r.rating }, reviewBody: r.comment || undefined }))
      } : {})
    });
  }
}

/** A worldwide product number with a valid check digit, not a code made up in the store (same rule as the API's Google feed). */
function isGtin(code: string) {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  const full = code.padStart(14, '0');
  if ((code.length === 12 || code.length === 13) && (full[1] === '2' || /^00[24]/.test(full))) return false;
  if (code.length === 8 && /^[02]/.test(code)) return false;
  const sum = [...full.slice(0, 13)].reduce((t, c, i) => t + +c * (i % 2 ? 1 : 3), 0);
  return (10 - sum % 10) % 10 === +full[13];
}
