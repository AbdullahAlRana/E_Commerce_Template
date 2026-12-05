import { Component, OnInit, inject } from '@angular/core';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { Crumb, SeoService } from '../../shared/seo.service';
import { RecentlyViewedService, ViewedProduct } from '../../shared/recently-viewed.service';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ProductService, CartService, ReviewService, WishlistService } from '../../core/services';
import { AuthService } from '../../core/services/auth.service';
import { Product, Review } from '../../core/models';
import { CurrencyPipe, DatePipe, DecimalPipe, NgFor, NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({ selector: 'app-product-detail', standalone: true, imports: [RouterLink, CurrencyPipe, DatePipe, DecimalPipe, NgFor, NgIf, FormsModule, BreadcrumbsComponent], template: `
  <app-breadcrumbs [items]="crumbs" />
  <div *ngIf="loading" class="loading-panel">Finding the details…</div>
  <div *ngIf="error && !product" class="empty-state"><p>{{error}}</p><a routerLink="/products" class="button-secondary">Browse the collection</a></div>
  <div *ngIf="product" class="product-detail">
    <div class="detail-image"><span class="product-badge" *ngIf="product.isFeatured">Customer favorite</span><img [src]="product.primaryImageUrl || fallbackImage" [alt]="product.name"></div>
    <section class="detail-copy"><span class="eyebrow">{{product.categoryName || 'Everyday essentials'}}</span><h1>{{product.name}}</h1><div class="rating" *ngIf="product.reviewCount"><span>★</span> {{product.averageRating | number:'1.1-1'}} <span class="review-count">({{product.reviewCount}} reviews)</span></div><div class="detail-price">{{product.effectivePrice | currency}}<span *ngIf="product.discountPrice && product.discountPrice < product.price" class="old-price">{{product.price | currency}}</span></div><div class="stock-note"><span [class.out-of-stock]="!product.stockQuantity">●</span> {{product.stockQuantity ? (product.stockQuantity < 5 ? 'Only ' + product.stockQuantity + ' left in stock' : 'Ready to ship') : 'Currently unavailable'}}</div><p class="description">{{product.description || 'A considered piece for everyday living. Thoughtfully selected for quality, usefulness, and a little bit of joy.'}}</p>
      <div class="purchase-row"><label class="quantity-select">Qty <input type="number" [(ngModel)]="qty" min="1" [max]="product.stockQuantity" aria-label="Quantity"></label><button (click)="addToCart()" [disabled]="!product.stockQuantity || adding" class="button-primary add-button">{{adding ? 'Adding…' : added ? 'Added to your bag ✓' : 'Add to bag'}}</button><button (click)="toggleWishlist()" class="button-secondary save-button" [attr.aria-label]="saved ? 'Remove from wishlist' : 'Save to wishlist'" [attr.aria-pressed]="saved">{{saved ? '♥ Saved' : '♡'}}</button></div>
      <p *ngIf="message" [class.error-message]="messageError" class="status-message" role="status">{{message}}</p><div class="detail-promises"><div><span>↗</span><div><strong>Easy delivery</strong><small>Complimentary over $100</small></div></div><div><span>↺</span><div><strong>Made to feel easy</strong><small>Order updates from start to finish</small></div></div></div>
    </section>
  </div>
  <section *ngIf="product" class="reviews-section"><div class="section-heading"><div><span class="eyebrow">From the community</span><h2>Notes from customers</h2></div><span class="review-count">{{reviews.length}} reviews</span></div><div *ngIf="!reviews.length" class="review-empty">No reviews just yet. Be the first to share a note.</div><article *ngFor="let r of reviews" class="review-card"><div class="review-header"><strong>{{r.userName}}</strong><span>{{'★'.repeat(r.rating)}}{{'☆'.repeat(5-r.rating)}}</span></div><p>{{r.comment || 'Loved this piece.'}}</p><small>{{r.createdAt | date:'mediumDate'}}</small></article><div class="write-review surface"><h3>Leave a note</h3><p>Already tried it? Let others know what you think.</p><div class="review-controls"><label class="field-label" for="rating">Your rating</label><select id="rating" [(ngModel)]="newRating" class="field"><option [value]="5">★★★★★ — Loved it</option><option [value]="4">★★★★ — Really good</option><option [value]="3">★★★ — It’s nice</option><option [value]="2">★★ — Could be better</option><option [value]="1">★ — Not for me</option></select><label class="field-label" for="review">Your note</label><textarea id="review" [(ngModel)]="newComment" class="field" rows="3" placeholder="What did you think?"></textarea><button (click)="submitReview()" [disabled]="reviewing" class="button-secondary">{{reviewing ? 'Sending…' : 'Share your note'}}</button><p *ngIf="reviewMessage" class="review-message">{{reviewMessage}}</p></div></div></section>
  @if (product && related.length) {
    <section class="more-section"><div class="section-heading"><div><span class="eyebrow">You might also like</span><h2>More from {{ product.categoryName || 'the collection' }}</h2></div>
      <a [routerLink]="['/products']" [queryParams]="{ category: product.categoryId }" class="text-link">View all →</a></div>
      <div class="rail">@for (p of related; track p.id) {
        <a [routerLink]="['/products', p.id]" class="product-card"><div class="product-image-wrap">@if (p.discountPrice && p.discountPrice < p.price) { <span class="product-badge">Sale</span> }<img [src]="p.primaryImageUrl || fallbackImage" [alt]="p.name" class="product-image" loading="lazy" /></div>
          <div class="product-title">{{ p.name }}</div><div class="product-price">{{ p.effectivePrice | currency }}@if (p.discountPrice && p.discountPrice < p.price) { <span class="product-price-old">{{ p.price | currency }}</span> }</div></a>
      }</div>
    </section>
  }
  @if (product && recent.length) {
    <section class="more-section"><div class="section-heading"><div><span class="eyebrow">Picking up where you left off</span><h2>Recently viewed</h2></div>
      <button type="button" class="text-link plain" (click)="clearRecent()">Clear</button></div>
      <div class="rail small">@for (p of recent; track p.id) {
        <a [routerLink]="['/products', p.id]" class="product-card"><div class="product-image-wrap"><img [src]="p.image || fallbackImage" [alt]="p.name" class="product-image" loading="lazy" /></div>
          <div class="product-title">{{ p.name }}</div><div class="product-price">{{ p.price | currency }}@if (p.oldPrice) { <span class="product-price-old">{{ p.oldPrice | currency }}</span> }</div></a>
      }</div>
    </section>
  }
  `, styles: [`
    .more-section{margin-top:56px}.rail{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(200px,1fr);gap:20px;overflow-x:auto;padding-bottom:6px;scroll-snap-type:x mandatory}.rail>*{scroll-snap-align:start}.rail.small{grid-auto-columns:minmax(150px,180px)}.text-link{font-size:12px;font-weight:600;color:var(--brand)}.text-link.plain{border:0;background:none;padding:0}
    .breadcrumb{font-size:12px;color:var(--muted);display:inline-block;margin:3px 0 22px}.product-detail{display:grid;grid-template-columns:1.05fr .95fr;gap:7%;align-items:start}.detail-image{position:relative;aspect-ratio:1/1.08;background:#f0eee8;border-radius:7px;overflow:hidden}.detail-image>img{width:100%;height:100%;object-fit:cover}.detail-copy{padding:22px 0}.detail-copy h1{font-size:clamp(32px,4vw,46px);margin:9px 0}.rating{font-size:12px;color:var(--brand);margin:6px 0}.rating>span:first-child{color:#b38a49}.review-count{color:var(--muted)}.detail-price{font-size:24px;font-weight:700;color:var(--brand-dark);margin-top:19px}.old-price{font-size:14px;color:#999;text-decoration:line-through;font-weight:400;margin-left:10px}.stock-note{font-size:11px;color:var(--muted);margin:7px 0 20px}.stock-note span{color:var(--brand);font-size:10px;margin-right:5px}.stock-note .out-of-stock{color:var(--danger)}.description{font-size:14px;line-height:1.8;color:#62685f;border-top:1px solid var(--line);padding-top:18px}.purchase-row{display:flex;gap:9px;margin-top:23px}.quantity-select{display:flex;align-items:center;gap:8px;border:1px solid var(--line);padding:0 10px;border-radius:4px;font-size:11px}.quantity-select input{width:36px;border:0;padding:10px 0}.add-button{flex:1}.save-button{min-width:48px;font-size:19px}.status-message{margin-top:12px}.error-message{background:#fbefec;color:var(--danger)}.detail-promises{border-top:1px solid var(--line);margin-top:25px;padding-top:17px;display:grid;gap:12px}.detail-promises>div{display:flex;align-items:center;gap:12px}.detail-promises>div>span{font-size:19px;color:var(--brand)}.detail-promises strong,.detail-promises small{display:block}.detail-promises strong{font-size:11px}.detail-promises small{font-size:10px;color:var(--muted)}.reviews-section{margin-top:64px;padding-top:32px;border-top:1px solid var(--line)}.reviews-section .section-heading{margin-bottom:18px}.reviews-section h2{font-size:26px;margin:6px 0}.review-empty{font-size:12px;color:var(--muted);padding:18px 0}.review-card{padding:17px 0;border-bottom:1px solid var(--line)}.review-header{display:flex;justify-content:space-between;font-size:12px}.review-header span{color:#b38a49}.review-card p{font-size:13px;color:#62685f;margin:7px 0}.review-card small{font-size:10px;color:var(--muted)}.write-review{margin-top:24px;padding:22px}.write-review h3{font-size:17px;margin:0 0 4px}.write-review>p{font-size:12px;color:var(--muted)}.review-controls{display:grid;gap:8px;max-width:520px}.review-controls .field-label:not(:first-child){margin-top:10px}.review-controls button{justify-self:start;margin-top:6px}.review-message{font-size:12px;color:var(--brand)}.loading-panel{text-align:center;padding:65px;color:var(--muted)}@media(max-width:700px){.product-detail{grid-template-columns:1fr;gap:5px}.detail-copy{padding:18px 0}.detail-image{aspect-ratio:1/1}.reviews-section{margin-top:35px}}
  `] })
export class ProductDetailComponent implements OnInit {
  product: Product | null = null; reviews: Review[] = [];
  qty = 1; newRating = 5; newComment = ''; loading = true; adding = false; added = false; saved = false; reviewing = false; error = ''; message = ''; messageError = false; reviewMessage = '';
  readonly fallbackImage = 'https://images.unsplash.com/photo-1490312278390-ab64016e0aa9?auto=format&fit=crop&w=900&q=80';
  private auth = inject(AuthService);
  private seo = inject(SeoService);
  private recentlyViewed = inject(RecentlyViewedService);
  crumbs: Crumb[] = [{ label: 'Shop', link: '/products' }];
  related: Product[] = [];
  recent: ViewedProduct[] = [];
  constructor(private route: ActivatedRoute, private ps: ProductService, private cart: CartService, private rs: ReviewService, private ws: WishlistService) {}
  ngOnInit() {
    // Subscribe (not snapshot) so following a related-product link reloads this page.
    this.route.paramMap.subscribe(params => this.loadProduct(params.get('id')!));
  }
  private loadProduct(id: string) {
    this.loading = true; this.error = ''; this.product = null; this.related = []; this.message = ''; this.added = false; this.qty = 1; this.reviews = [];
    this.recent = this.recentlyViewed.others(id).slice(0, 8);
    this.ps.get(id).subscribe({
      next: p => {
        this.product = p; this.loading = false;
        this.crumbs = [{ label: 'Shop', link: '/products' }, ...(p.categoryPath ?? []).map(c => ({ label: c.name, link: '/products', queryParams: { category: c.id } })), { label: p.name }];
        this.seo.set({ title: p.name, description: p.description || `${p.name} from Everyday${p.categoryName ? ' · ' + p.categoryName : ''}.`, image: p.primaryImageUrl });
        this.recentlyViewed.add(p);
        this.ps.related(p.id, 8).subscribe({ next: r => this.related = r, error: () => this.related = [] });
      },
      error: () => { this.error = 'We couldn’t find that product.'; this.loading = false; this.seo.set({ title: 'Product not found' }); }
    });
    this.rs.byProduct(id).subscribe({ next: r => this.reviews = r, error: () => this.reviews = [] });
    // Show whether it's already saved, so the button can toggle.
    this.saved = false;
    if (this.auth.isLoggedIn) this.ws.get().subscribe({ next: ids => this.saved = ids.includes(id), error: () => undefined });
  }
  clearRecent() { this.recentlyViewed.clear(); this.recent = []; }
  addToCart() {
    if (!this.product) return;
    if (!Number.isInteger(this.qty) || this.qty < 1 || this.qty > this.product.stockQuantity) { this.message = 'Choose a quantity available in stock.'; this.messageError = true; return; }
    this.adding = true; this.message = '';
    this.cart.add(this.product.id, this.qty).subscribe({ next: () => { this.adding = false; this.added = true; this.messageError = false; this.message = 'Added to your bag. You can keep browsing or head to checkout.'; }, error: () => { this.adding = false; this.message = 'We couldn’t add this item. Please try again.'; this.messageError = true; } });
  }
  toggleWishlist() {
    if (!this.product) return;
    if (!this.auth.isLoggedIn) { this.message = 'Sign in to save favorites to your wishlist.'; this.messageError = true; return; }
    const wasSaved = this.saved;
    this.saved = !wasSaved;
    (wasSaved ? this.ws.remove(this.product.id) : this.ws.add(this.product.id)).subscribe({
      next: () => { this.messageError = false; this.message = wasSaved ? 'Removed from your wishlist.' : 'Saved to your wishlist.'; },
      error: () => { this.saved = wasSaved; this.message = 'We couldn’t update your wishlist. Please try again.'; this.messageError = true; }
    });
  }
  submitReview() {
    if (!this.product) return;
    this.reviewing = true; this.reviewMessage = '';
    this.rs.create({ productId: this.product.id, rating: this.newRating, comment: this.newComment.trim() }).subscribe({ next: r => { this.reviews.unshift(r); this.newComment = ''; this.reviewing = false; this.reviewMessage = 'Thanks for sharing your note.'; }, error: e => { this.reviewing = false; this.reviewMessage = e?.status === 401 ? 'Sign in before sharing a review.' : (e?.error?.message || 'We couldn’t post your review.'); } });
  }
}
