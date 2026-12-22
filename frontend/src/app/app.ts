import { TranslatePipe } from './core/i18n/t.pipe';
import { I18nService } from './core/i18n/i18n.service';
import { StoreSettingsService, moneyText } from './core/services/store-settings.service';
import { Component, HostListener, LOCALE_ID, NgZone, computed, inject, signal } from '@angular/core';
import { AsyncPipe, CurrencyPipe, DOCUMENT } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from './core/services/auth.service';
import { CartService } from './core/services/cart.service';
import { CartItem, CategoryNode } from './core/models';
import { CategoryService } from './core/services/category.service';
import { GlobalSearchComponent } from './shared/global-search.component';
import { CategoryMenuComponent } from './shared/category-menu.component';
import { CategoryHintComponent } from './shared/category-hint.component';
import { SeoService } from './shared/seo.service';
import { SiteFooterComponent } from './shared/site-footer.component';

@Component({
  selector: 'app-root',
  imports: [AsyncPipe, CurrencyPipe, TranslatePipe, RouterOutlet, RouterLink, RouterLinkActive, GlobalSearchComponent, CategoryMenuComponent, CategoryHintComponent, SiteFooterComponent],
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
    const amount = moneyText(s.freeShippingThreshold, s.currency, this.localeId);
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
  categories: CategoryNode[] = [];
  get initials() {
    const u = this.auth.user();
    return ((u?.firstName?.[0] ?? '') + (u?.lastName?.[0] ?? '')).toUpperCase() || (u?.email?.[0] ?? '?').toUpperCase();
  }

  /** First visit only: the Categories button dances and shows a few photos, until the menu is opened or the moment passes. */
  readonly catHint = signal(false);
  /** Single letters can only move on their own in scripts that don't join them; other languages move as one word. */
  readonly catLetters = computed(() => { const w = this.i18n.t('nav.categories'); return this.catHint() && /^[\p{Script=Latin}\s]+$/u.test(w) ? [...w] : [w]; });
  private zone = inject(NgZone);
  private inviteTimer?: ReturnType<typeof setTimeout>;
  private inviteToCategories() {
    clearTimeout(this.inviteTimer);
    if (this.catHint()) this.endInvite();
    let seen = true;
    try { seen = !!localStorage.getItem('everyday.categoriesSeen'); } catch { /* storage blocked: don't repeat it on every page */ }
    if (this.categories.length < 3 || this.auth.isStaff || seen || !/^\/(products)?$/.test(location.pathname)) return;
    // Outside the zone, so that this wait doesn't keep the page from counting as settled.
    this.zone.runOutsideAngular(() => this.inviteTimer = setTimeout(() => {
      if (this.catOpen() || this.cartOpen || this.profileOpen) return;
      this.catHint.set(true);
      this.inviteTimer = setTimeout(() => this.endInvite(), 12_000);
    }, 2500));
  }
  private endInvite() {
    clearTimeout(this.inviteTimer);
    this.catHint.set(false);
    try { localStorage.setItem('everyday.categoriesSeen', '1'); } catch { /* storage blocked */ }
  }

  readonly catOpen = signal(false);
  readonly catMobile = signal(false);
  readonly catFocus = signal(false);
  /** Opened by a click, so it stays open when the mouse moves away. */
  private catPinned = false;
  private catTimer?: ReturnType<typeof setTimeout>;
  private catButton: HTMLElement | null = null;
  toggleCategories(e: MouseEvent, mobile = false) {
    clearTimeout(this.catTimer);
    // The mouse opens the menu just before the click lands; that click keeps it open instead of closing it.
    if (this.catOpen() && (this.catPinned || mobile)) { this.closeCategories(); return; }
    this.catPinned = true;
    const from = e.currentTarget as HTMLElement;
    this.catButton = from.closest('.cat-wrap')?.querySelector<HTMLElement>('.cat-trigger') ?? from;
    this.endInvite();
    this.catMobile.set(mobile);
    this.catFocus.set(e.detail === 0);
    this.catOpen.set(true);
  }
  closeCategories(returnFocus = false) {
    clearTimeout(this.catTimer);
    if (!this.catOpen()) return;
    this.catOpen.set(false);
    this.catPinned = false;
    if (returnFocus) this.catButton?.focus();
  }
  hoverCategories(e: PointerEvent, over: boolean) {
    if (e.pointerType !== 'mouse') return;
    const button = e.currentTarget as HTMLElement;
    clearTimeout(this.catTimer);
    if (!over) { this.hoverPanel(false); return; }
    if (!this.catOpen()) this.catTimer = setTimeout(() => { this.endInvite(); this.catButton = button; this.catMobile.set(false); this.catFocus.set(false); this.catOpen.set(true); }, 140);
  }
  hoverPanel(over: boolean) {
    clearTimeout(this.catTimer);
    if (!over && !this.catPinned) this.catTimer = setTimeout(() => this.closeCategories(), 320);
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
    if (this.catOpen() && !target.closest('.cat-wrap, .cat-peek, app-category-menu')) this.closeCategories();
  }

  constructor(public auth: AuthService, private cartService: CartService, router: Router, categoryService: CategoryService) {
    this.cartService.load().subscribe({ error: () => undefined });
    categoryService.tree().subscribe({ next: t => { this.categories = t; this.inviteToCategories(); }, error: () => undefined });
    const start = inject(DOCUMENT).location.pathname;
    this.isStudio = start.startsWith('/admin') || start.startsWith('/pos');
    inject(SeoService); // clears the previous page's search data on every navigation
    router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(e => { const url = (e as NavigationEnd).urlAfterRedirects; this.isStudio = url.startsWith('/admin') || url.startsWith('/pos'); this.profileOpen = false; this.closeCategories(); this.inviteToCategories(); });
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
    if (this.catHint()) this.endInvite();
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
