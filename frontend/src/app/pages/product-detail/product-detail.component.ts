import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, LOCALE_ID, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { CurrencyPipe, DatePipe, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ProductService } from '../../core/services/product.service';
import { CartService } from '../../core/services/cart.service';
import { ReviewService } from '../../core/services/review.service';
import { WishlistService } from '../../core/services/wishlist.service';
import { AuthService } from '../../core/services/auth.service';
import { Product, Review } from '../../core/models';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { RichContentComponent, excerpt } from '../../shared/rich-content.component';
import { Crumb, SeoService } from '../../shared/seo.service';
import { RecentlyViewedService, ViewedProduct } from '../../shared/recently-viewed.service';
import { StoreSettingsService } from '../../core/services/store-settings.service';
const FALLBACK = 'https://images.unsplash.com/photo-1490312278390-ab64016e0aa9?auto=format&fit=crop&w=1200&q=80';
type Tab = 'description' | 'details' | 'delivery';

@Component({
  selector: 'app-product-detail',
  standalone: true,
  imports: [RouterLink, CurrencyPipe, DatePipe, FormsModule, BreadcrumbsComponent, RichContentComponent],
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
  auth = inject(AuthService);

  readonly fallback = FALLBACK;
  product = signal<Product | null>(null);
  loading = signal(true);
  notFound = signal(false);
  crumbs = signal<Crumb[]>([{ label: 'Shop', link: '/products' }]);
  related = signal<Product[]>([]);
  recent = signal<ViewedProduct[]>([]);

  // gallery
  active = signal(0);
  lightbox = signal(false);
  zoom = signal<{ x: number; y: number } | null>(null);
  images = computed(() => {
    const p = this.product();
    const list = [...(p?.images ?? [])].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder).map(i => i.url);
    return list.length ? list : [p?.primaryImageUrl || FALLBACK];
  });

  // purchase
  qty = signal(1);
  adding = signal(false);
  added = signal(false);
  saved = signal(false);
  message = signal<{ text: string; error: boolean } | null>(null);
  onSale = computed(() => { const p = this.product(); return !!p?.discountPrice && p.discountPrice < p.price; });
  savings = computed(() => { const p = this.product(); return p && this.onSale() ? { amount: p.price - p.effectivePrice, pct: Math.round((1 - p.effectivePrice / p.price) * 100) } : null; });
  stock = computed(() => {
    const q = this.product()?.stockQuantity ?? 0;
    if (q <= 0) return { tone: 'out', label: 'Out of stock', note: 'We’re restocking soon. Save it to your wishlist so you don’t lose it.' };
    if (q <= 5) return { tone: 'low', label: `Only ${q} left`, note: 'Order soon — this one is running low.' };
    return { tone: 'in', label: 'In stock', note: 'Ready to ship, usually within 1–2 business days.' };
  });
  /** How far the bag (plus this item) is from free delivery, per Studio → Settings. Null when free delivery is off. */
  freeShipping = computed(() => {
    const p = this.product(); if (!p) return null;
    const threshold = this.storeSettings.settings().freeShippingThreshold; if (threshold == null) return null;
    const bag = this.cartTotal() + (this.added() ? 0 : p.effectivePrice * this.qty());
    return bag >= threshold ? { done: true, remaining: 0, pct: 100 } : { done: false, remaining: threshold - bag, pct: Math.round(bag / threshold * 100) };
  });
  private money0 = (v: number) => {
    const c = this.storeSettings.settings().currency;
    try { return new Intl.NumberFormat(this.locale, { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(v); } catch { return `${v} ${c}`; }
  };
  /** Delivery promise line, from the store's delivery settings. */
  deliveryPromise = computed(() => {
    const s = this.storeSettings.settings();
    return s.freeShippingThreshold != null ? `Free over ${this.money0(s.freeShippingThreshold)} · ships in 1–2 days` : `Flat ${this.money0(s.shippingFlatRate)} delivery · ships in 1–2 days`;
  });
  /** Delivery tab copy, from the store's delivery settings. */
  deliveryTab = computed(() => {
    const s = this.storeSettings.settings();
    const charge = s.freeShippingThreshold != null
      ? `Delivery is free on orders over ${this.money0(s.freeShippingThreshold)}; otherwise a flat ${this.money0(s.shippingFlatRate)} applies.`
      : `Delivery is a flat ${this.money0(s.shippingFlatRate)} per order.`;
    return `Orders ship within 1–2 business days with tracking. ${charge} You’ll get an email when your order ships.`;
  });
  private cartTotal = signal(0);

  // content
  tab = signal<Tab>('description');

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
  }

  ngOnInit() {
    this.route.paramMap.subscribe(params => this.load(params.get('slug')!));
    this.cart.cart$.subscribe(c => this.cartTotal.set(c?.subTotal ?? 0));
    this.destroyRef.onDestroy(() => { this.observer?.disconnect(); this.doc.getElementById('ld-product')?.remove(); this.doc.body.style.overflow = ''; });
  }

  private load(slug: string) {
    this.loading.set(true); this.notFound.set(false); this.product.set(null); this.related.set([]); this.reviews.set([]);
    this.active.set(0); this.qty.set(1); this.added.set(false); this.message.set(null); this.tab.set('description');
    this.newRating.set(0); this.newComment.set(''); this.reviewMessage.set(null);
    this.recent.set(this.recentlyViewed.othersThan(slug).slice(0, 8));
    this.ps.getBySlug(slug).subscribe({
      next: p => {
        this.recent.set(this.recentlyViewed.others(p.id).slice(0, 8));
        this.rs.byProduct(p.id).subscribe({ next: r => { this.reviews.set(r); this.structuredData(p); }, error: () => this.reviews.set([]) });
        if (this.auth.isLoggedIn) this.ws.get().subscribe({ next: ids => this.saved.set(ids.includes(p.id)), error: () => undefined });
        this.product.set(p); this.loading.set(false);
        this.crumbs.set([{ label: 'Shop', link: '/products' }, ...(p.categoryPath ?? []).map(c => ({ label: c.name, link: '/products', queryParams: { category: c.id } })), { label: p.name }]);
        this.seo.set({ title: p.name, description: excerpt(p.description) || `${p.name} from Everyday${p.categoryName ? ' · ' + p.categoryName : ''}.`, image: p.primaryImageUrl });
        if (p.isActive) this.recentlyViewed.add(p);
        this.ps.related(p.id, 8).subscribe({ next: r => this.related.set(r), error: () => this.related.set([]) });
        this.structuredData(p);
      },
      error: () => { this.loading.set(false); this.notFound.set(true); this.seo.set({ title: 'Product not found' }); }
    });
    this.saved.set(false);
  }

  // ---- gallery
  select(i: number) { const n = this.images().length; this.active.set((i + n) % n); }
  onZoomMove(e: MouseEvent) {
    if (matchMedia('(hover: none)').matches) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.zoom.set({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
  }
  openLightbox() { this.lightbox.set(true); this.doc.body.style.overflow = 'hidden'; }
  closeLightbox() { this.lightbox.set(false); this.doc.body.style.overflow = ''; }
  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if (!this.lightbox()) return;
    if (e.key === 'Escape') this.closeLightbox();
    else if (e.key === 'ArrowRight') this.select(this.active() + 1);
    else if (e.key === 'ArrowLeft') this.select(this.active() - 1);
  }

  // ---- purchase
  setQty(v: number) { const max = Math.max(1, Math.min(99, this.product()?.stockQuantity ?? 1)); this.qty.set(Math.min(max, Math.max(1, Math.round(v) || 1))); }
  addToCart(thenCheckout = false) {
    const p = this.product(); if (!p) return;
    if (p.stockQuantity <= 0) return;
    this.adding.set(true); this.message.set(null);
    this.cart.add(p.id, this.qty()).subscribe({
      next: () => {
        this.adding.set(false); this.added.set(true);
        if (thenCheckout) { this.router.navigate(['/checkout']); return; }
        this.message.set({ text: `Added ${this.qty()} × ${p.name} to your bag.`, error: false });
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

  /** schema.org Product so search results can show price, stock and rating. */
  private structuredData(p: Product) {
    const s = this.ratingSummary();
    const data: Record<string, unknown> = {
      '@context': 'https://schema.org', '@type': 'Product', name: p.name, sku: p.sku, image: this.images(),
      description: excerpt(p.description, 500) || undefined, brand: p.brandName ? { '@type': 'Brand', name: p.brandName } : undefined,
      category: (p.categoryPath ?? []).map(c => c.name).join(' > ') || undefined,
      offers: { '@type': 'Offer', priceCurrency: this.storeSettings.settings().currency, price: p.effectivePrice.toFixed(2), url: location.href, availability: p.stockQuantity > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' },
      ...(s.total ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: s.avg.toFixed(1), reviewCount: s.total } } : {})
    };
    let el = this.doc.getElementById('ld-product');
    if (!el) { el = this.doc.createElement('script'); el.id = 'ld-product'; el.setAttribute('type', 'application/ld+json'); this.doc.head.appendChild(el); }
    el.textContent = JSON.stringify(data);
  }
}
