import { PhotoDirective } from '../../shared/photo.directive';
import { BagSuggestionsComponent } from '../../shared/bag-suggestions.component';
import { StoreSettingsService } from '../../core/services/store-settings.service';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { CartService } from '../../core/services';
import { Cart, CartItem } from '../../core/models';
import { CurrencyPipe, NgFor, NgIf } from '@angular/common';

@Component({ selector: 'app-cart', standalone: true, imports: [PhotoDirective, RouterLink, CurrencyPipe, NgFor, NgIf, BreadcrumbsComponent, BagSuggestionsComponent], template: `
  <app-breadcrumbs [items]="[{ label: 'Shop', link: '/products' }, { label: 'Bag' }]" />
  <div class="cart-heading"><div><span class="eyebrow">Your good finds</span><h1>Shopping bag</h1><p *ngIf="cart?.items?.length">{{cart?.totalItems}} {{cart?.totalItems === 1 ? 'piece' : 'pieces'}} in your bag</p></div><a routerLink="/products" class="continue-link">← Keep exploring</a></div>
  <div *ngIf="loading" class="loading-panel">Opening your bag…</div>
  <div *ngIf="error" class="error-message" role="alert">{{error}} <button *ngIf="failed" type="button" class="remove-button" (click)="load()">Try again</button></div>
  <p *ngIf="cartSvc.notice()" class="bag-notice" role="status">{{cartSvc.notice()}}</p>
  <div *ngIf="!loading && cart && cart.items.length" class="cart-layout">
    <section class="cart-items surface"><article *ngFor="let i of cart.items" class="cart-item"><a [routerLink]="['/products', i.productSlug]" class="cart-image"><img [photo]="i.productImage" sizes="110px" [alt]="i.productName" /></a><div class="item-info"><a [routerLink]="['/products', i.productSlug]" class="item-name" [queryParams]="i.variantId ? { option: i.variantId } : null">{{i.productName}}</a><small *ngIf="i.variantName" class="line-option">{{i.variantName}}</small><span class="item-unit">{{i.unitPrice | currency}} each</span><div class="stepper"><button type="button" [disabled]="i.quantity <= 1" (click)="step(i, -1)" [attr.aria-label]="'One less ' + i.productName">−</button><input type="number" inputmode="numeric" [value]="i.quantity" (change)="update(i, $any($event.target))" min="1" [max]="i.stockQuantity" [attr.aria-label]="'Quantity of ' + i.productName" /><button type="button" [disabled]="i.quantity >= i.stockQuantity" (click)="step(i, 1)" [attr.aria-label]="'One more ' + i.productName">+</button></div></div><div class="item-total"><strong>{{i.total | currency}}</strong><button (click)="remove(i.id)" class="remove-button">Remove</button></div></article></section>
    <aside class="summary surface"><span class="eyebrow">At a glance</span><h2>Order summary</h2><div class="summary-line"><span>Subtotal</span><strong>{{cart.subTotal | currency}}</strong></div><div class="summary-line"><span>Delivery</span><span>{{!settings.settings().deliveryByArea && settings.shippingFor(cart.subTotal) === 0 ? 'Complimentary' : 'Calculated at checkout'}}</span></div><div class="summary-total"><span>Estimated total</span><strong>{{cart.subTotal | currency}}</strong></div><p class="summary-note">Taxes and delivery are confirmed at checkout.</p><a routerLink="/checkout" class="button-primary checkout-button">Continue to checkout <span>→</span></a><div class="secure-note">Secure checkout · Easy order tracking</div></aside>
    <div class="buy-bar"><div><small>Subtotal</small><strong>{{cart.subTotal | currency}}</strong></div><a routerLink="/checkout" class="button-primary">Checkout <span>→</span></a></div>
  </div>
  <app-bag-suggestions *ngIf="!loading && cart && cart.items.length" [productIds]="ids" />
  <div *ngIf="!loading && !failed && (!cart || !cart.items.length)" class="empty-state"><h2>Your bag is taking a little break</h2><p>When you find something you love, it’ll be waiting here.</p><a routerLink="/products" class="button-primary">Explore the collection</a></div>
  `, styles: [`
    .cart-heading{display:flex;align-items:flex-end;justify-content:space-between;margin:18px 0 28px}.cart-heading h1{margin:7px 0 3px}.cart-heading p{margin:0;color:var(--muted);font-size:13px}.continue-link{font-size:12px;color:var(--brand);padding-bottom:7px}.cart-layout{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:22px;align-items:start}.cart-items{padding:0 22px}.cart-item{display:grid;grid-template-columns:110px 1fr auto;gap:18px;padding:20px 0;border-bottom:1px solid var(--line)}.cart-item:last-child{border:0}.cart-image{width:110px;height:122px;border-radius:5px;overflow:hidden;background:#f1f0ea}.cart-image img{width:100%;height:100%;object-fit:cover}.item-info{display:flex;flex-direction:column;align-items:flex-start;gap:4px}.item-name{font-weight:600;font-size:14px}.item-unit{font-size:12px;color:var(--muted)}.stepper{display:inline-flex;align-items:center;margin-top:7px;border:1px solid var(--line);border-radius:99px;background:#fff}.stepper button{width:42px;height:42px;border:0;border-radius:50%;background:none;color:var(--ink);font-size:19px;line-height:1}.stepper input{width:38px;height:42px;padding:0;border:0;background:none;font-size:16px;font-weight:600;text-align:center;appearance:textfield;-moz-appearance:textfield}.stepper input::-webkit-inner-spin-button{appearance:none;margin:0}.stepper:focus-within{border-color:var(--brand)}.buy-bar{display:none}.item-total{display:flex;flex-direction:column;align-items:flex-end;justify-content:space-between;font-size:14px}.remove-button{border:0;background:none;color:var(--muted);min-height:44px;font-size:13px;text-decoration:underline;text-underline-offset:3px}.remove-button:hover{color:var(--danger)}.summary{padding:22px;position:sticky;top:150px}.summary h2{font-size:21px;margin:7px 0 20px}.summary-line,.summary-total{display:flex;justify-content:space-between;align-items:center;font-size:12px;padding:10px 0}.summary-line{border-bottom:1px solid var(--line);color:var(--muted)}.summary-line strong{color:var(--ink)}.summary-total{font-size:13px;margin-top:6px}.summary-total strong{font-size:18px}.summary-note{font-size:11px;color:var(--muted);margin:0 0 18px}.checkout-button{width:100%}.secure-note{text-align:center;font-size:10px;color:var(--muted);margin-top:14px}.empty-bag{font-size:36px;color:var(--brand);margin-bottom:10px}.loading-panel{text-align:center;padding:65px;color:var(--muted)}@media(max-width:760px){.cart-layout{grid-template-columns:1fr}.summary{position:static}.cart-heading{margin-top:5px}}@media(max-width:480px){.cart-items{padding:0 12px}.cart-item{grid-template-columns:78px 1fr auto;gap:10px}.cart-image{width:78px;height:92px}.item-name{font-size:14.5px;line-height:1.35}.item-total{font-size:14.5px}.item-unit{font-size:13px}}
    @media(max-width:360px){.cart-layout{grid-template-columns:minmax(0,1fr)}.cart-item{grid-template-columns:78px minmax(0,1fr)}.item-total{grid-column:2;flex-direction:row;align-items:center;justify-content:space-between}}
    @media(max-width:800px){.cart-heading{margin-bottom:18px}.cart-heading p{font-size:14px}.continue-link{font-size:14px}.summary-line,.summary-total{font-size:14.5px}.summary-note,.secure-note{font-size:13px}.buy-bar{position:fixed;z-index:44;inset:auto 0 0;display:flex;align-items:center;gap:16px;padding:10px max(16px,env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));background:#fff;box-shadow:0 -8px 28px rgba(20,28,22,.12)}.buy-bar div{flex:1}.buy-bar small,.buy-bar strong{display:block;line-height:1.3}.buy-bar small{color:var(--muted);font-size:12.5px}.buy-bar strong{font-size:18px}.buy-bar a{min-width:160px;min-height:50px!important}}
  `] })
export class CartComponent implements OnInit {
  readonly settings = inject(StoreSettingsService);
  cart: Cart | null = null;
  loading = true;
  error = '';
  /** The bag itself could not be read, so nothing may claim it is empty. */
  failed = false;
  private destroy = inject(DestroyRef);
  ids: string[] = [];
  constructor(readonly cartSvc: CartService) {}
  ngOnInit() { this.cartSvc.notice.set(''); this.cartSvc.cart$.pipe(takeUntilDestroyed(this.destroy)).subscribe(c => { this.cart = c; const ids = (c?.items ?? []).map(i => i.productId); if (ids.join() !== this.ids.join()) this.ids = ids; }); this.load(); }
  load() {
    this.loading = true; this.failed = false; this.error = '';
    this.cartSvc.load().subscribe({ next: c => { this.cart = c; this.loading = false; }, error: () => { this.error = 'We couldn’t load your bag.'; this.failed = true; this.loading = false; } });
  }
  update(item: CartItem, field: HTMLInputElement) {
    const quantity = Number(field.value);
    // The field always ends up showing what is in the bag.
    const back = () => field.value = String(this.cart?.items.find(i => i.id === item.id)?.quantity ?? item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) { this.error = 'Choose a quantity of at least one.'; back(); return; }
    this.error = ''; this.cartSvc.notice.set('');
    this.cartSvc.update(item.id, quantity).subscribe({ next: back, error: e => { this.error = e?.error?.message || (e instanceof Error ? e.message : '') || 'We couldn’t update that quantity. Please try again.'; back(); } });
  }
  step(item: CartItem, by: number) {
    this.error = ''; this.cartSvc.notice.set('');
    this.cartSvc.update(item.id, item.quantity + by).subscribe({ error: e => this.error = e?.error?.message || 'We couldn’t update that quantity. Please try again.' });
  }
  remove(id: string) { this.error = ''; this.cartSvc.remove(id).subscribe({ error: () => this.error = 'We couldn’t remove that item. Please try again.' }); }
}
