import { TranslatePipe } from './core/i18n/t.pipe';
import { I18nService } from './core/i18n/i18n.service';
import { StoreSettingsService } from './core/services/store-settings.service';
import { Component, HostListener, LOCALE_ID, inject } from '@angular/core';
import { AsyncPipe, CurrencyPipe } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from './core/services/auth.service';
import { CartService } from './core/services/cart.service';
import { CartItem, CategoryNode } from './core/models';
import { CategoryService } from './core/services/category.service';
import { GlobalSearchComponent } from './shared/global-search.component';
import { SiteFooterComponent } from './shared/site-footer.component';

@Component({
  selector: 'app-root',
  imports: [AsyncPipe, CurrencyPipe, TranslatePipe, RouterOutlet, RouterLink, RouterLinkActive, GlobalSearchComponent, SiteFooterComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  readonly store = inject(StoreSettingsService);
  private i18n = inject(I18nService);
  private localeId = inject(LOCALE_ID);
  /** "Complimentary delivery on orders over …", from the store's delivery settings; empty when free delivery is off. */
  freeShippingText() {
    const s = this.store.settings();
    if (s.freeShippingThreshold == null) return '';
    let amount: string;
    try { amount = new Intl.NumberFormat(this.localeId, { style: 'currency', currency: s.currency, maximumFractionDigits: 0 }).format(s.freeShippingThreshold); }
    catch { amount = `${s.freeShippingThreshold} ${s.currency}`; }
    return this.i18n.t('promo.freeShipping', { amount });
  }

  year = new Date().getFullYear();
  cartOpen = false;
  cartLoading = false;
  cartError = '';
  private previousBodyOverflow = '';
  private returnFocusTarget: HTMLElement | null = null;
  get cart$() { return this.cartService.cart$; }

  /** Staff workspaces have their own full-screen shells, so storefront chrome is hidden there. */
  isStudio = false;
  profileOpen = false;
  megaOpen = false;
  categories: CategoryNode[] = [];
  get initials() {
    const u = this.auth.user();
    return ((u?.firstName?.[0] ?? '') + (u?.lastName?.[0] ?? '')).toUpperCase() || (u?.email?.[0] ?? '?').toUpperCase();
  }
  toggleProfileMenu() { this.profileOpen = !this.profileOpen; }
  closeProfileMenu(returnFocus = false) {
    this.profileOpen = false;
    if (returnFocus) document.querySelector<HTMLElement>('.pm-trigger')?.focus();
  }
  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (this.profileOpen && !target.closest('.pm')) this.profileOpen = false;
    if (this.megaOpen && !target.closest('.mega')) this.megaOpen = false;
  }

  constructor(public auth: AuthService, private cartService: CartService, router: Router, categoryService: CategoryService) {
    this.cartService.load().subscribe({ error: () => undefined });
    categoryService.tree().subscribe({ next: t => this.categories = t, error: () => undefined });
    this.isStudio = location.pathname.startsWith('/admin') || location.pathname.startsWith('/pos');
    router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(e => { const url = (e as NavigationEnd).urlAfterRedirects; this.isStudio = url.startsWith('/admin') || url.startsWith('/pos'); this.profileOpen = false; this.megaOpen = false; });
  }

  openCart() {
    if (this.cartOpen) return;
    this.cartOpen = true;
    this.cartError = '';
    this.returnFocusTarget = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    this.cartLoading = true;
    this.cartService.load().subscribe({
      next: () => this.cartLoading = false,
      error: () => { this.cartLoading = false; this.cartError = 'Your bag could not be refreshed. Try again in a moment.'; }
    });
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.bag-drawer .drawer-close')?.focus());
  }

  closeCart() {
    this.cartOpen = false;
    document.body.style.overflow = this.previousBodyOverflow;
    requestAnimationFrame(() => this.returnFocusTarget?.focus());
    this.returnFocusTarget = null;
  }

  refreshCart() {
    this.cartError = '';
    this.cartLoading = true;
    this.cartService.load().subscribe({
      next: () => this.cartLoading = false,
      error: () => { this.cartLoading = false; this.cartError = 'Your bag could not be refreshed. Try again in a moment.'; }
    });
  }

  onEscape(event: Event) {
    if (this.cartOpen && event instanceof KeyboardEvent && event.key === 'Escape') {
      event.preventDefault();
      this.closeCart();
    }
  }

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
      this.cartError = `Only ${item.stockQuantity} available right now.`;
      return;
    }
    this.cartError = '';
    this.cartService.update(item.id, quantity).subscribe({ error: () => this.cartError = 'We could not update that quantity. Please try again.' });
  }

  removeItem(itemId: string) {
    this.cartError = '';
    this.cartService.remove(itemId).subscribe({ error: () => this.cartError = 'We could not remove that item. Please try again.' });
  }

  clearCart() {
    this.cartError = '';
    this.cartService.clear().subscribe({ error: () => this.cartError = 'We could not clear your bag. Please try again.' });
  }
}
