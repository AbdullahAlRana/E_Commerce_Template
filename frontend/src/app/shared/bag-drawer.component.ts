import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { CartItem } from '../core/models';
import { CartService } from '../core/services/cart.service';
import { IconComponent } from '../pages/admin/ui/icon.component';
import { BagSuggestionsComponent } from './bag-suggestions.component';
import { PhotoDirective } from './photo.directive';

/** The bag that slides in from the side. Loaded only when somebody is about to open it. */
@Component({
  selector: 'app-bag-drawer', standalone: true, imports: [CurrencyPipe, RouterLink, PhotoDirective, IconComponent, BagSuggestionsComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' }, styleUrl: './bag-drawer.component.css',
  template: `
  <button class="bag-backdrop" type="button" aria-label="Close shopping bag" (click)="close()"></button>
  <aside class="bag-drawer" role="dialog" aria-modal="true" aria-labelledby="bag-drawer-title" (keydown)="trapFocus($event)">
    <header class="drawer-head"><div class="drawer-title"><h2 id="bag-drawer-title">Your bag</h2>@if (cart(); as bag) { <span>{{bag.totalItems}} {{bag.totalItems === 1 ? 'item' : 'items'}}</span> }</div><button class="drawer-close" type="button" aria-label="Close shopping bag" (click)="close()">×</button></header>
    @if (promo()) { <div class="drawer-promo">{{ promo() }}</div> }
    @if (notice()) { <p class="bag-notice in-drawer" role="status">{{ notice() }}</p> }
    @if (error()) { <div class="error-message drawer-error" role="alert"><span>{{error()}}</span><button type="button" (click)="load()">Try again</button></div> }
    @if (loading()) {
      <div class="drawer-loading" role="status">Refreshing your bag…</div>
    } @else if (cart(); as bag) {
      @if (bag.items.length) {
        <div class="drawer-items">
          @for (item of bag.items; track item.id) {
            <article class="drawer-item">
              <a class="drawer-image" [routerLink]="['/products', item.productSlug]" (click)="close()"><img [photo]="item.productImage" sizes="90px" [alt]="item.productName" /></a>
              <div class="drawer-item-info"><a class="drawer-item-name" [routerLink]="['/products', item.productSlug]" (click)="close()">{{item.productName}}</a>@if (item.variantName) { <small class="line-option">{{ item.variantName }}</small> }<span class="drawer-price">{{item.unitPrice | currency}}</span><div class="drawer-quantity" [attr.aria-label]="'Quantity ' + item.quantity"><button type="button" [disabled]="item.quantity <= 1" (click)="changeQuantity(item, -1)" [attr.aria-label]="'Decrease quantity of ' + item.productName">−</button><span>{{item.quantity}}</span><button type="button" [disabled]="item.quantity >= item.stockQuantity" (click)="changeQuantity(item, 1)" [attr.aria-label]="'Increase quantity of ' + item.productName">+</button></div></div>
              <button class="drawer-remove" type="button" (click)="removeItem(item.id)" [attr.aria-label]="'Remove ' + item.productName">×</button>
            </article>
          }
          <app-bag-suggestions [compact]="true" [productIds]="ids()" (leave)="close()" />
        </div>
        <footer class="drawer-footer"><div class="drawer-subtotal"><span>Subtotal</span><strong>{{bag.subTotal | currency}}</strong></div><p class="drawer-tax-note">Taxes and delivery are confirmed at checkout.</p><a routerLink="/checkout" class="button-primary drawer-checkout" (click)="close()">Continue to checkout <span>→</span></a><a routerLink="/cart" class="button-secondary drawer-view-cart" (click)="close()">View full bag</a><button class="drawer-clear" type="button" (click)="clearCart()">Clear bag</button></footer>
      } @else {
        <div class="drawer-empty"><div><div class="drawer-empty-symbol"><s-icon name="bag" [size]="26" /></div><h3>Your bag is taking a break</h3><p>Find something lovely and it’ll be waiting here.</p><a routerLink="/products" class="button-primary" (click)="close()">Explore the collection</a></div></div>
      }
    } @else {
      <div class="drawer-empty"><div><div class="drawer-empty-symbol">!</div><h3>Your bag is unavailable</h3><p>We couldn’t connect to your bag right now. Try again in a moment.</p><button type="button" class="button-secondary" (click)="load()">Try again</button></div></div>
    }
  </aside>
  `
})
export class BagDrawerComponent implements OnInit, OnDestroy {
  /** Line about free delivery, or empty. */
  promo = input('');
  closed = output<void>();
  private bagService = inject(CartService);
  readonly cart = toSignal(this.bagService.cart$, { initialValue: null });
  readonly notice = this.bagService.notice;
  readonly ids = computed(() => (this.cart()?.items ?? []).map(i => i.productId), { equal: (a, b) => a.join() === b.join() });
  loading = signal(true); error = signal('');
  private overflow = document.body.style.overflow;
  private before = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  constructor() { afterNextRender(() => document.querySelector<HTMLElement>('.bag-drawer .drawer-close')?.focus()); }
  ngOnInit() { this.notice.set(''); document.body.style.overflow = 'hidden'; this.load(); }
  ngOnDestroy() { document.body.style.overflow = this.overflow; const to = this.before; requestAnimationFrame(() => to?.focus()); }
  close() { this.closed.emit(); }
  load() {
    this.error.set(''); this.loading.set(true);
    this.bagService.load().subscribe({ next: () => this.loading.set(false), error: () => { this.loading.set(false); this.error.set('Your bag could not be refreshed. Try again in a moment.'); } });
  }
  @HostListener('document:keydown.escape', ['$event']) onEscape(e: Event) { e.preventDefault(); this.close(); }

  trapFocus(event: KeyboardEvent) {
    if (event.key !== 'Tab') return;
    const drawer = event.currentTarget as HTMLElement;
    const focusable = drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    if (!focusable.length) return;
    const first = focusable.item(0);
    const last = focusable.item(focusable.length - 1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  changeQuantity(item: CartItem, change: number) {
    const quantity = item.quantity + change;
    if (quantity < 1) {
      this.removeItem(item.id);
      return;
    }
    if (quantity > item.stockQuantity) {
      this.error.set(`Only ${item.stockQuantity} available right now.`);
      return;
    }
    this.error.set(''); this.bagService.notice.set('');
    this.bagService.update(item.id, quantity).subscribe({ error: e => this.error.set(e?.error?.message || 'We could not update that quantity. Please try again.') });
  }

  removeItem(itemId: string) {
    this.error.set('');
    this.bagService.remove(itemId).subscribe({ error: () => this.error.set('We could not remove that item. Please try again.') });
  }

  clearCart() {
    this.error.set('');
    this.bagService.clear().subscribe({ error: () => this.error.set('We could not clear your bag. Please try again.') });
  }
}
