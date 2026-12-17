import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProductService } from '../../core/services/product.service';
import { StoreSettingsService } from '../../core/services/store-settings.service';
import { Product } from '../../core/models';
import { CurrencyPipe, NgFor, NgIf } from '@angular/common';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [RouterLink, CurrencyPipe, NgFor, NgIf],
  template: `
  <section class="home-hero">
    <div class="hero-copy"><span class="eyebrow">A little more everyday</span><h1>Make room for<br><span>good things.</span></h1><p>Considered essentials for the spaces you live in and the moments you make.</p><a routerLink="/products" class="button-primary">Explore the collection <span aria-hidden="true">→</span></a><div class="hero-note"><span>✳</span> Thoughtfully selected, made to be kept.</div></div>
    <div class="hero-art" role="img" aria-label="Warm, sunlit still life of home essentials"><div class="hero-sun"></div><div class="hero-arch"></div><div class="hero-vase vase-one"></div><div class="hero-vase vase-two"></div><div class="hero-stem stem-one"></div><div class="hero-stem stem-two"></div><div class="hero-art-label">THE SLOW LIVING EDIT<br><span>Objects for a softer pace</span></div></div>
  </section>
  <section class="value-row" aria-label="Our promises"><div><span>01</span><strong>Thoughtful quality</strong><small>Chosen to last beyond a season</small></div><div><span>02</span><strong>Easy delivery</strong><small *ngIf="freeOver() != null">Complimentary over {{ freeOver() | currency }}</small><small *ngIf="freeOver() == null">Flat {{ flatRate() | currency }} delivery</small></div><div><span>03</span><strong>Here to help</strong><small>Real people, every step</small></div></section>
  <section class="featured-section"><div class="section-heading"><div><span class="eyebrow">The good stuff</span><h2>Picked for you</h2><p>A few everyday favorites to get you started.</p></div><a routerLink="/products" class="text-link">View everything <span aria-hidden="true">→</span></a></div>
    <div *ngIf="loading" class="loading-row" aria-live="polite">Finding your next favorite…</div>
    <div *ngIf="error" class="empty-state"><p>{{error}}</p><button class="button-secondary" (click)="load()">Try again</button></div>
    <div *ngIf="!loading && !error && products.length" class="product-grid">
      <a *ngFor="let p of products" [routerLink]="['/products', p.slug]" class="product-card"><div class="product-image-wrap"><span class="product-badge" *ngIf="p.isFeatured">Customer favorite</span><img [src]="p.primaryImageUrl || fallbackImage" [alt]="p.name" class="product-image" loading="lazy" /></div><div class="product-title">{{p.name}}</div><div class="product-meta" *ngIf="p.categoryName">{{p.categoryName}}</div><div class="product-price">{{p.effectivePrice | currency}}<span class="product-price-old" *ngIf="p.discountPrice && p.discountPrice < p.price">{{p.price | currency}}</span></div></a>
    </div>
    <div *ngIf="!loading && !error && !products.length" class="empty-state"><h3>New favorites are on their way</h3><p>Explore the full collection to see what’s available.</p><a routerLink="/products" class="button-secondary">Browse products</a></div>
  </section>
  `,
  styles: [`
    .home-hero{display:grid;grid-template-columns:1fr 1fr;min-height:440px;background:#f0f0e9;border-radius:8px;overflow:hidden}.hero-copy{padding:62px 7% 42px 10%;display:flex;align-items:flex-start;justify-content:center;flex-direction:column}.hero-copy h1{font-size:clamp(46px,6vw,72px);margin:15px 0 17px;line-height:1.02;letter-spacing:-.065em}.hero-copy h1 span{color:var(--brand)}.hero-copy>p{max-width:370px;color:#697066;line-height:1.75;margin-bottom:24px}.hero-note{margin-top:25px;font-size:11px;color:#777e73}.hero-note span{color:var(--brand);font-size:17px;margin-right:6px}.hero-art{position:relative;overflow:hidden;min-height:390px;background:linear-gradient(135deg,#e6dfd1,#c8c9b8 65%,#adb8a7)}.hero-sun{position:absolute;width:240px;height:240px;border-radius:50%;background:#eee5d1;right:13%;top:12%;opacity:.9}.hero-arch{position:absolute;width:290px;height:375px;border-radius:160px 160px 0 0;background:#bec5b3;right:18%;bottom:-62px;box-shadow:inset 12px 0 22px #aeb5a5}.hero-vase{position:absolute;z-index:2;bottom:52px;background:linear-gradient(100deg,#ad684f,#c17c60 42%,#995740);box-shadow:15px 22px 28px #7b705b44}.vase-one{height:160px;width:97px;right:43%;border-radius:44% 44% 27% 27%/28% 28% 14% 14%}.vase-one:before{content:'';position:absolute;left:36px;top:-21px;width:25px;height:34px;background:#ad684f;border-radius:6px 6px 0 0}.vase-two{height:112px;width:78px;right:20%;bottom:48px;border-radius:39% 39% 24% 24%/27% 27% 12% 12%;background:linear-gradient(100deg,#737a65,#96977a 60%,#69715f)}.stem-one,.stem-two{position:absolute;z-index:3;width:2px;height:115px;right:49%;bottom:205px;background:#657354;transform:rotate(-21deg);transform-origin:bottom}.stem-two{right:47%;height:105px;transform:rotate(20deg)}.stem-one:before,.stem-two:before{content:'';position:absolute;top:7px;left:-21px;width:38px;height:18px;border-radius:100% 0 100% 0;background:#748265;transform:rotate(-26deg)}.stem-two:before{left:-3px;transform:rotate(36deg)}.hero-art-label{position:absolute;z-index:4;right:22px;bottom:22px;text-align:right;font-size:9px;letter-spacing:.16em;color:#fff;font-weight:700}.hero-art-label span{font-weight:400;letter-spacing:.02em;opacity:.8}.value-row{display:grid;grid-template-columns:repeat(3,1fr);padding:29px 5%;border-bottom:1px solid var(--line);gap:20px}.value-row div{display:grid;grid-template-columns:32px 1fr;column-gap:10px;align-items:center}.value-row div>span{grid-row:span 2;font-size:11px;color:var(--brand)}.value-row strong{font-size:12px}.value-row small{font-size:11px;color:var(--muted)}.featured-section{padding-top:48px}.section-heading{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:22px}.section-heading h2{margin:5px 0 3px;font-size:29px}.section-heading p{margin:0;color:var(--muted);font-size:13px}.text-link{font-size:12px;font-weight:600;color:var(--brand);padding-bottom:5px}.loading-row{padding:44px 0;text-align:center;color:var(--muted);font-size:13px}@media(max-width:700px){.home-hero{grid-template-columns:1fr}.hero-copy{padding:42px 28px 34px}.hero-copy h1{font-size:54px}.hero-art{min-height:310px}.hero-arch{height:320px}.value-row{padding:20px 0;gap:10px}.value-row div{grid-template-columns:22px 1fr;column-gap:6px}.value-row strong{font-size:10px}.value-row small{font-size:9px}.section-heading h2{font-size:25px}}
  `]
})
export class HomeComponent implements OnInit {
  private settings = inject(StoreSettingsService);
  /** Free-delivery threshold and flat fee from Studio → Settings. */
  freeOver = () => this.settings.settings().freeShippingThreshold;
  flatRate = () => this.settings.settings().shippingFlatRate;
  products: Product[] = [];
  loading = true;
  error = '';
  readonly fallbackImage = 'https://images.unsplash.com/photo-1490312278390-ab64016e0aa9?auto=format&fit=crop&w=800&q=80';
  constructor(private ps: ProductService) {}
  ngOnInit() { this.load(); }
  load() {
    this.loading = true;
    this.error = '';
    this.ps.getAll({ pageSize: 8, featured: true }).subscribe({
      next: result => {
        if (result.items.length) { this.products = result.items; this.loading = false; return; }
        this.ps.getAll({ pageSize: 8 }).subscribe({
          next: fallback => { this.products = fallback.items; this.loading = false; },
          error: () => { this.error = 'We couldn’t load the collection right now.'; this.loading = false; }
        });
      },
      error: () => { this.error = 'We couldn’t load the collection right now.'; this.loading = false; }
    });
  }
}
