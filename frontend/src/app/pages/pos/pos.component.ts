import { LiveService, ProductNews } from '../../core/services/live.service';
import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Unit, less, unitsOf } from './pos-units';
import { Product, PagedResult } from '../../core/models';
import { environment } from '../../../environments/environment';
import { PosLocalStore, PosMembershipRecord, PosPaymentLine, PosSaleRecord } from './pos-local-store';
import { CARD, PosApi, currencyDecimals, errorText, isRetryable, round } from './pos-api';
import { PosPrinter } from './pos-printer';
import { PosShiftService } from './pos-shift.service';
import { PosDialogDirective } from './pos-dialog.directive';
import { PosPaymentComponent } from './pos-payment.component';
import { PosSalesPanelComponent } from './pos-sales-panel.component';
import { PosShiftPanelComponent } from './pos-shift-panel.component';
import { AuthService } from '../../core/services/auth.service';
import { StoreSettingsService } from '../../core/services/store-settings.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/t.pipe';
import { IconComponent } from '../admin/ui/icon.component';

type DiscountMode = 'amount' | 'percent';
/** `id` is the option's id for a product with options, otherwise the product's. */
interface CartLine { id: string; quantity: number; discountMode?: DiscountMode; discountValue?: number; }
interface Ticket { cart: CartLine[]; customerName: string; customerPhone: string; customerEmail: string; discountMode: DiscountMode; discountValue: number; note?: string; }
interface HeldTicket extends Ticket { id: string; label: string; heldAt: string; }
interface Toast { id: number; kind: 'ok' | 'warn' | 'error'; text: string; undo?: () => void; }
interface Question { title: string; text: string; confirm: string; run: () => void; }
type SortKey = 'name' | 'price-asc' | 'price-desc' | 'stock';
type Panel = 'none' | 'payment' | 'customer' | 'held' | 'history' | 'receipt' | 'shortcuts' | 'shift';

const HELD_KEY = 'pos.heldTickets', TICKET_KEY = 'pos.ticket';
const HEARTBEAT_MS = 30_000, CATALOG_EVERY = 10; // heartbeats between catalog refreshes
const EMAIL = /^[^\s@]+@[^\s@]+$/;

@Component({
  selector: 'app-pos', standalone: true,
  imports: [CurrencyPipe, DatePipe, DecimalPipe, FormsModule, RouterLink, TranslatePipe, IconComponent, PosDialogDirective, PosPaymentComponent, PosSalesPanelComponent, PosShiftPanelComponent],
  templateUrl: './pos.component.html', styleUrls: ['./pos-shared.css', './pos.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.dark]': 'dark()' }
})
export class PosComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private api = inject(PosApi);
  private local = inject(PosLocalStore);
  readonly auth = inject(AuthService);
  private store = inject(StoreSettingsService);
  readonly printer = inject(PosPrinter);
  readonly shift = inject(PosShiftService);
  readonly i18n = inject(I18nService);
  private searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  private payment = viewChild(PosPaymentComponent);
  private timer?: ReturnType<typeof setInterval>;
  private beats = 0;
  private toastSeq = 0;
  private audio?: AudioContext;

  // Catalog
  products = signal<Product[]>([]);
  search = signal('');
  category = signal<string>('all');
  sort = signal<SortKey>('name');
  inStockOnly = signal(false);
  view = signal<'grid' | 'list'>(localStorage.getItem('pos.view') === 'list' ? 'list' : 'grid');
  page = signal(1);
  readonly pageSize = 24;

  // Ticket
  cart = signal<CartLine[]>([]);
  editing = signal<string | null>(null);
  lastAddedId = signal<string | null>(null);
  discountMode = signal<DiscountMode>('percent');
  discountValue = signal(0);
  note = signal('');
  customerName = signal('');
  customerPhone = signal('');
  customerEmail = signal('');
  membership = signal<PosMembershipRecord | null>(null);
  membershipChecked = signal(false);
  membershipLoading = signal(false);
  redeem = signal(false);

  // State
  sales = signal<PosSaleRecord[]>([]);
  held = signal<HeldTicket[]>((readJson<HeldTicket[]>(localStorage, HELD_KEY) ?? []).map(t => ({ ...t, cart: t.cart.map(keyed) })));
  panel = signal<Panel>('none');
  question = signal<Question | null>(null);
  lastSale = signal<PosSaleRecord | null>(null);
  online = signal(navigator.onLine);
  loading = signal(true);
  saving = signal(false);
  syncing = signal(false);
  refreshing = signal(false);
  dark = signal(localStorage.getItem('pos.theme') === 'dark');
  sound = signal(localStorage.getItem('pos.sound') !== 'off');
  autoPrint = signal(localStorage.getItem('pos.autoPrint') === 'on');
  now = signal(new Date());
  toasts = signal<Toast[]>([]);

  // Store settings
  settings = this.store.settings;
  currencyCode = computed(() => this.settings().currency);
  taxRate = computed(() => this.settings().taxRate);
  decimals = computed(() => currencyDecimals(this.currencyCode()));
  maxDiscount = computed(() => this.auth.isAdmin ? 100 : this.settings().posMaxCashierDiscountPercent);
  canRefund = computed(() => this.auth.isAdmin || this.settings().posCashierCanRefund);

  constructor() {
    effect(() => localStorage.setItem('pos.view', this.view()));
    effect(() => localStorage.setItem('pos.theme', this.dark() ? 'dark' : 'light'));
    effect(() => localStorage.setItem('pos.sound', this.sound() ? 'on' : 'off'));
    effect(() => localStorage.setItem('pos.autoPrint', this.autoPrint() ? 'on' : 'off'));
    effect(() => localStorage.setItem(HELD_KEY, JSON.stringify(this.held())));
    // A reload must not lose the ticket. It is kept per tab, so two tabs never share one.
    const saved = readJson<Ticket>(sessionStorage, TICKET_KEY);
    if (saved?.cart?.length) this.putTicket(saved);
    effect(() => sessionStorage.setItem(TICKET_KEY, JSON.stringify(this.takeTicket())));
  }

  // ---------- Derived catalog ----------
  categories = computed(() => {
    const counts = new Map<string, number>();
    for (const p of this.products()) { const c = this.categoryOf(p); counts.set(c, (counts.get(c) ?? 0) + 1); }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }));
  });
  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const cat = this.category();
    const list = this.products().filter(p => (cat === 'all' || this.categoryOf(p) === cat) && (!this.inStockOnly() || p.stockQuantity > 0)
      && (!q || [p.name, p.sku, p.barcode, p.brandName, p.categoryName, ...(p.variants ?? []).flatMap(v => [v.name, v.sku, v.barcode])].some(v => v?.toLowerCase().includes(q))));
    switch (this.sort()) {
      case 'price-asc': return list.sort((a, b) => a.effectivePrice - b.effectivePrice);
      case 'price-desc': return list.sort((a, b) => b.effectivePrice - a.effectivePrice);
      case 'stock': return list.sort((a, b) => b.stockQuantity - a.stockQuantity);
      default: return list.sort((a, b) => a.name.localeCompare(b.name));
    }
  });
  pageCount = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  currentPage = computed(() => Math.min(this.page(), this.pageCount()));
  visibleProducts = computed(() => { const s = (this.currentPage() - 1) * this.pageSize; return this.filtered().slice(s, s + this.pageSize); });
  private byId = computed(() => new Map(this.products().flatMap(unitsOf).map(u => [u.id, u])));
  private unitQty = computed(() => new Map(this.cart().map(l => [l.id, l.quantity])));
  /** Per product, for the badges on the cards. */
  cartQty = computed(() => { const n = new Map<string, number>(); for (const l of this.lines()) n.set(l.product.productId, (n.get(l.product.productId) ?? 0) + l.quantity); return n; });
  /** The product whose option is being chosen, and how many were asked for. */
  choosing = signal<{ product: Product; units: Unit[]; quantity: number } | null>(null);

  // ---------- Derived ticket ----------
  lines = computed(() => this.cart().flatMap(line => {
    const product = this.byId().get(line.id);
    if (!product) return [];
    const gross = round(product.effectivePrice * line.quantity);
    const discount = this.discountOf(gross, line.discountMode, line.discountValue);
    return [{ ...line, product, unitPrice: product.effectivePrice, gross, discount, lineTotal: round(gross - discount) }];
  }));
  gross = computed(() => round(this.lines().reduce((s, l) => s + l.gross, 0)));
  lineDiscounts = computed(() => round(this.lines().reduce((s, l) => s + l.discount, 0)));
  subtotal = computed(() => round(this.gross() - this.lineDiscounts()));
  discount = computed(() => this.discountOf(this.subtotal(), this.discountMode(), this.discountValue()));
  overDiscount = computed(() => round(this.lineDiscounts() + this.discount()) > round(this.gross() * this.maxDiscount() / 100) + (this.maxDiscount() > 0 ? 0.005 : 0));
  /** What the member's points could pay on this ticket right now. */
  redeemable = computed(() => {
    const m = this.membership(); const value = this.settings().loyaltyPointValue;
    if (!m?.found || m.stale || value <= 0) return { points: 0, amount: 0 };
    const points = Math.min(m.points, Math.floor(round((this.subtotal() - this.discount()) / value, 4)));
    return { points, amount: round(points * value) };
  });
  redeemed = computed(() => this.redeem() && this.redeemable().amount > 0 ? this.redeemable() : { points: 0, amount: 0 });
  taxable = computed(() => round(this.subtotal() - this.discount() - this.redeemed().amount));
  tax = computed(() => round(this.taxable() * this.taxRate(), this.decimals()));
  total = computed(() => round(this.taxable() + this.tax()));
  /** Phones: whether the ticket covers the catalog. It closes by itself when a sale is done. */
  ticketOpen = signal(false);
  private closeTicket = effect(() => { if (!this.itemCount()) untracked(() => this.ticketOpen.set(false)); });
  itemCount = computed(() => this.lines().reduce((s, l) => s + l.quantity, 0));
  hasCustomer = computed(() => !!(this.customerName().trim() || this.customerPhone().trim() || this.customerEmail().trim()));

  // ---------- Derived sales ----------
  pendingCount = computed(() => this.sales().filter(s => s.state === 'queued').length);
  reviewCount = computed(() => this.sales().filter(s => s.state === 'needs-review').length);
  shiftStats = computed(() => {
    const id = this.shift.current()?.id; const r = this.shift.report();
    const waiting = this.sales().filter(s => s.state === 'queued' && id && this.shift.resolve(s.shiftId) === id);
    return { count: (r?.salesCount ?? 0) + waiting.length, net: (r?.netSales ?? 0) + waiting.reduce((n, s) => n + s.total, 0) };
  });

  // ---------- Live stock and prices ----------
  private live = inject(LiveService);
  private news = new Map<string, ProductNews>();
  private newsTimer?: ReturnType<typeof setTimeout>;
  private liveSub = this.live.products$.subscribe(list => {
    for (const n of list) this.news.set(n.id, n);
    clearTimeout(this.newsTimer); this.newsTimer = setTimeout(() => this.applyNews(), 400);
  });
  private resyncSub = this.live.resync$.subscribe(() => void this.refreshCatalog());
  /** Stock changes at once; a price waits until the open ticket is finished. */
  private applyNews() {
    if (!this.news.size) return;
    const waiting = this.waitingToSync(), free = !this.cart().length;
    let unknown = false;
    const known = new Map(this.products().map(p => [p.id, p]));
    for (const n of this.news.values()) if (!n.gone && (!known.has(n.id) || (n.variants ?? []).some(v => !known.get(n.id)!.variants?.some(x => x.id === v.id)))) unknown = true;
    this.products.update(list => list.map(p => {
      const n = this.news.get(p.id); if (!n) return p;
      const now = new Map((n.variants ?? []).map(v => [v.id, v]));
      const variants = p.variants?.map(v => ({ ...v, stockQuantity: n.gone ? 0 : now.get(v.id)?.stockQuantity ?? 0, priceExtra: free ? now.get(v.id)?.priceExtra ?? v.priceExtra : v.priceExtra }));
      const next = less({ ...p, variants, stockQuantity: n.gone ? 0 : n.stockQuantity }, waiting);
      return free && !n.gone ? { ...next, price: n.price, discountPrice: n.discountPrice ?? undefined, effectivePrice: n.discountPrice ?? n.price } : next;
    }));
    if (free) { this.news.clear(); if (unknown) void this.refreshCatalog(); } else if (this.panel() !== 'payment') this.fitToStock();
    void this.local.replaceProducts(this.products()).catch(() => undefined);
  }
  /** Units sold here that the store doesn't know about yet. */
  private waitingToSync() {
    const waiting = new Map<string, number>();
    for (const s of this.sales()) if (s.state === 'queued') for (const i of s.items) { const id = i.variantId ?? i.productId; waiting.set(id, (waiting.get(id) ?? 0) + i.quantity); }
    return waiting;
  }
  private whenTicketEnds = effect(() => { if (!this.cart().length) untracked(() => this.applyNews()); });

  // ---------- Lifecycle ----------
  async ngOnInit() {
    this.timer = setInterval(() => void this.heartbeat(), HEARTBEAT_MS);
    void navigator.storage?.persist?.().catch(() => undefined);
    void this.cacheShell();
    try {
      await this.local.pruneSales();
      this.products.set(await this.local.getProducts());
      this.sales.set(await this.local.getSales());
    } catch (e) { this.toast('error', errorText(e, this.i18n.t('pos.toast.storage'))); }
    if (this.products().length) this.loading.set(false);
    if (navigator.onLine) { await this.heartbeat(); await this.refreshCatalog(); }
    this.loading.set(false);
    this.focusSearch();
  }
  ngOnDestroy() { clearInterval(this.timer); clearTimeout(this.newsTimer); this.liveSub.unsubscribe(); this.resyncSub.unsubscribe(); void this.audio?.close(); }

  /** The first visit loads its files before the service worker is in control, so store them for an offline start here. */
  private async cacheShell() {
    if (!navigator.serviceWorker || !('caches' in window) || !await navigator.serviceWorker.getRegistration()) return;
    try {
      const cache = await caches.open('everyday-static-v1');
      const files = performance.getEntriesByType('resource').map(r => r.name).filter(u => u.startsWith(location.origin) && /\.(js|css|woff2)(\?|$)/.test(u));
      for (const url of new Set(files)) if (!await cache.match(url)) await cache.add(url);
    } catch { /* offline start is best effort */ }
  }

  /** Notices a store that went away or came back even when the browser still reports a network. */
  private async heartbeat() {
    this.now.set(new Date());
    if (!navigator.onLine) { this.online.set(false); return; }
    try { await this.shift.refresh(); this.online.set(true); }
    catch (e) { if (isRetryable(e)) { this.online.set(false); return; } }
    await this.syncPending();
    if (++this.beats % CATALOG_EVERY === 0) await this.refreshCatalog();
  }
  /** Another register tab held or recalled a ticket. */
  @HostListener('window:storage', ['$event']) onStorage(e: StorageEvent) { if (e.key === HELD_KEY) this.held.set((readJson<HeldTicket[]>(localStorage, HELD_KEY) ?? []).map(t => ({ ...t, cart: t.cart.map(keyed) }))); }
  @HostListener('window:online') onOnline() { this.toast('ok', this.i18n.t('pos.toast.backOnline')); void this.heartbeat().then(() => this.refreshCatalog()); }
  @HostListener('window:offline') onOffline() { this.online.set(false); this.toast('warn', this.i18n.t('pos.toast.offline')); }

  // ---------- Keyboard ----------
  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    if (this.question()) { if (e.key === 'Escape') { e.preventDefault(); this.question.set(null); } return; }
    if (this.choosing()) { if (e.key === 'Escape') { e.preventDefault(); this.choosing.set(null); this.focusSearch(); } return; }
    if (e.key === 'Escape') { if (this.panel() !== 'none') { e.preventDefault(); this.dismiss(); } else if (this.search()) this.setSearch(''); return; }
    if (e.key === 'F9' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      if (this.panel() === 'payment') this.payment()?.submit(); else if (this.panel() === 'receipt') this.dismiss(); else if (this.panel() === 'none') this.openPayment();
      return;
    }
    const open: Record<string, () => void> = { F4: () => this.holdTicket(), F6: () => this.openPanel('held'), F7: () => this.openPanel('customer'), F8: () => this.openPanel('history'), F10: () => this.openPanel('shift') };
    if (e.key === 'F2' || open[e.key]) {
      e.preventDefault();
      // Leaving a payment has its own question, so shortcuts never close it.
      if (this.panel() === 'payment') return;
      if (e.key === 'F2') { this.dismiss(); this.focusSearch(); } else open[e.key]();
      return;
    }
    if (typing || this.panel() !== 'none' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); this.focusSearch(); }
    else if (e.key === '?') { e.preventDefault(); this.openPanel('shortcuts'); }
    // A scanner types like a keyboard: catch it even when the search box lost focus.
    else if (/^[a-z0-9]$/i.test(e.key)) this.searchInput()?.nativeElement.focus();
  }

  // ---------- Catalog ----------
  private categoryOf(p: Product) { return p.categoryName || this.i18n.t('pos.uncategorized'); }
  setSearch(v: string) { this.search.set(v); this.page.set(1); }
  setCategory(c: string) { this.category.set(c); this.page.set(1); }
  focusSearch() { setTimeout(() => this.searchInput()?.nativeElement.focus({ preventScroll: true })); }

  /** Enter in the search box: an exact barcode or SKU, "3*CODE" for several, or the only match. */
  async scan() {
    const raw = this.search().trim();
    const [, times, rest] = /^(\d{1,3})\*(.+)$/.exec(raw) ?? [];
    const code = (rest ?? raw).trim().toLowerCase();
    if (!code) return;
    const exact = (list: Product[]): Product | undefined => {
      const all: Product[] = [...list.flatMap(unitsOf), ...list];
      return all.find(p => p.barcode?.toLowerCase() === code) ?? all.find(p => p.sku.toLowerCase() === code);
    };
    let product = exact(this.products()) ?? (this.filtered().length === 1 && !times ? this.filtered()[0] : undefined);
    if (!product && this.online()) {
      // It may have been added to the store since the last catalog refresh.
      try {
        const fresh = (await this.fetchProducts(1, code)).items, waiting = this.waitingToSync(), found = exact(fresh.map(p => less(p, waiting)));
        if (found) { product = found; const ids = new Set(fresh.map(p => p.id)); this.products.update(list => [...list.filter(p => !ids.has(p.id)), ...fresh.map(p => less(p, waiting))]); }
      } catch { /* reported as no match below */ }
    }
    if (product && this.add(product, Number(times ?? 1))) { this.setSearch(''); return; }
    if (!product) { this.toast('warn', this.i18n.t('pos.toast.noMatch', { q: raw })); this.beep(false); }
    this.searchInput()?.nativeElement.select(); // the next scan replaces this one instead of adding to it
  }

  /** With options, asks which one first. Returns whether the search box can be cleared. */
  add(product: Product, quantity = 1): boolean {
    if (product.variants?.length && product.stockQuantity > 0) {
      const units = unitsOf(product);
      if (units.length === 1) return this.add(units[0], quantity);
      this.choosing.set({ product, units, quantity }); return true;
    }
    const inCart = this.unitQty().get(product.id) ?? 0;
    const problem = product.stockQuantity < 1 ? this.i18n.t('pos.toast.outOfStock', { name: product.name })
      : inCart + quantity > product.stockQuantity ? this.i18n.t('pos.toast.onlyN', { n: product.stockQuantity, name: product.name }) : '';
    if (problem || quantity < 1) { this.toast('warn', problem || this.i18n.t('pos.toast.onlyAvailable', { n: 1 })); this.beep(false); return false; }
    this.cart.update(lines => inCart ? lines.map(l => l.id === product.id ? { ...l, quantity: l.quantity + quantity } : l) : [...lines, { id: product.id, quantity }]);
    this.beep(true);
    this.lastAddedId.set(product.id);
    setTimeout(() => { if (this.lastAddedId() === product.id) this.lastAddedId.set(null); }, 700);
    return true;
  }
  choose(u: Unit) { const c = this.choosing(); if (c && this.add(u, c.quantity)) { this.choosing.set(null); this.focusSearch(); } }
  setQuantity(id: string, value: number) {
    const q = Math.floor(Number(value) || 0);
    if (q < 1) { this.remove(id); return 0; }
    const max = Math.min(999, this.byId().get(id)?.stockQuantity ?? 999);
    if (q > max) this.toast('warn', this.i18n.t('pos.toast.onlyAvailable', { n: max }));
    this.cart.update(lines => lines.map(l => l.id === id ? { ...l, quantity: Math.min(q, max) } : l));
    return Math.min(q, max);
  }
  commitQuantity(id: string, field: HTMLInputElement) { field.value = String(this.setQuantity(id, Number(field.value))); }
  remove(id: string) {
    const at = this.cart().findIndex(l => l.id === id), line = this.cart()[at], ticket = this.ticketNo;
    if (!line) return;
    this.cart.update(lines => lines.filter(l => l.id !== id));
    this.toast('ok', this.i18n.t('pos.toast.removed', { name: this.byId().get(id)?.name ?? '' }), () => {
      // Only this line comes back, and only to the ticket it was on.
      if (ticket === this.ticketNo) this.cart.update(lines => lines.some(l => l.id === id) ? lines : [...lines.slice(0, at), line, ...lines.slice(at)]);
    });
  }

  // ---------- Ticket ----------
  private takeTicket(): Ticket {
    return { cart: this.cart(), customerName: this.customerName(), customerPhone: this.customerPhone(), customerEmail: this.customerEmail(), discountMode: this.discountMode(), discountValue: this.discountValue(), note: this.note() };
  }
  /** Changes with every new, recalled or finished ticket. */
  private ticketNo = 0;
  private putTicket(t: Ticket) {
    this.ticketNo++;
    this.cart.set(t.cart.map(keyed)); this.customerName.set(t.customerName); this.customerPhone.set(t.customerPhone); this.customerEmail.set(t.customerEmail);
    this.discountMode.set(t.discountMode); this.discountValue.set(t.discountValue); this.note.set(t.note ?? '');
    this.customerDetailsChanged(); this.editing.set(null);
  }
  private clearTicket() { this.putTicket({ cart: [], customerName: '', customerPhone: '', customerEmail: '', discountMode: 'percent', discountValue: 0 }); }
  voidTicket() {
    if (!this.cart().length) return;
    const before = this.takeTicket();
    this.clearTicket();
    this.toast('ok', this.i18n.t('pos.toast.voided'), () => { if (this.cart().length) this.holdTicket(); this.putTicket(before); });
  }

  private discountOf(base: number, mode?: DiscountMode, value?: number) {
    const v = Math.max(0, Number(value) || 0);
    return Math.min(base, round(mode === 'percent' ? base * Math.min(v, 100) / 100 : v, this.decimals()));
  }
  setDiscount(mode: DiscountMode, value: unknown) { this.discountMode.set(mode); this.discountValue.set(Math.max(0, Number(value) || 0)); }
  setLineDiscount(id: string, mode: DiscountMode, value: unknown) { this.cart.update(lines => lines.map(l => l.id === id ? { ...l, discountMode: mode, discountValue: Math.max(0, Number(value) || 0) } : l)); }

  holdTicket() {
    if (!this.cart().length) { this.toast('warn', this.i18n.t('pos.toast.nothingToHold')); return; }
    const ticket: HeldTicket = { ...this.takeTicket(), id: crypto.randomUUID(), heldAt: new Date().toISOString(), label: this.customerName().trim() || this.i18n.t('pos.ticketN', { n: this.held().length + 1 }) };
    this.held.update(h => [ticket, ...h]);
    this.clearTicket(); this.panel.set('none'); this.focusSearch();
    this.toast('ok', this.i18n.t('pos.toast.held', { label: ticket.label }));
  }
  recallTicket(t: HeldTicket) {
    if (this.cart().length) this.holdTicket();
    this.held.update(h => h.filter(x => x.id !== t.id));
    this.putTicket(t);
    this.fitToStock();
    this.dismiss();
  }
  discardHeld(t: HeldTicket) { this.held.update(h => h.filter(x => x.id !== t.id)); this.toast('ok', this.i18n.t('pos.toast.discarded', { label: t.label }), () => this.held.update(h => [t, ...h])); }
  heldTotal(t: HeldTicket) { return t.cart.reduce((s, l) => s + (this.byId().get(l.id)?.effectivePrice ?? 0) * l.quantity, 0); }
  heldCount(t: HeldTicket) { return t.cart.reduce((s, l) => s + l.quantity, 0); }

  /** Stock and catalog can change while a ticket waits; say so instead of failing at payment. */
  private fitToStock() {
    if (!this.products().length) return;
    const fitted = this.cart().flatMap(l => { const max = Math.min(999, this.byId().get(l.id)?.stockQuantity ?? 0); return max < 1 ? [] : [{ ...l, quantity: Math.min(l.quantity, max) }]; });
    if (fitted.length !== this.cart().length || fitted.some((l, i) => l.quantity !== this.cart()[i].quantity)) { this.cart.set(fitted); this.toast('warn', this.i18n.t('pos.toast.ticketAdjusted')); }
  }

  // ---------- Panels ----------
  openPanel(p: Panel) { if (this.panel() !== 'payment') this.panel.set(p); }
  dismiss() {
    if (this.panel() === 'payment') { this.payment()?.cancel(); return; }
    this.panel.set('none'); this.focusSearch();
  }
  /** A shift that could only be opened on this device means the store cannot be reached. */
  leaveShift() { if (this.shift.current()?.state === 'queued') this.online.set(false); this.dismiss(); }
  leavePayment(e: { cardTaken: boolean }) {
    // The ticket stayed as it was while the customer paid; stock may have moved meanwhile.
    const leave = () => { this.panel.set('none'); this.fitToStock(); this.focusSearch(); };
    if (e.cardTaken) this.question.set({ title: this.i18n.t('pos.leavePayment'), text: this.i18n.t('pos.leavePaymentCard'), confirm: this.i18n.t('pos.leaveAnyway'), run: leave });
    else leave();
  }
  answer(q: Question) { this.question.set(null); q.run(); }

  openPayment() {
    if (!this.itemCount()) { this.toast('warn', this.i18n.t('pos.toast.addItems')); return; }
    if (!this.shift.current()) { this.toast('warn', this.i18n.t('pos.toast.openShift')); this.panel.set('shift'); return; }
    if (this.overDiscount()) { this.toast('error', this.maxDiscount() ? this.i18n.t('pos.toast.discountLimit', { n: this.maxDiscount() }) : this.i18n.t('pos.toast.adminDiscount')); return; }
    // The store rejects malformed contacts, and by then the customer has paid and left.
    const digits = this.customerPhone().replace(/\D/g, '').length;
    if ((this.customerEmail().trim() && !EMAIL.test(this.customerEmail().trim())) || (this.customerPhone().trim() && (digits < 7 || digits > 15))) { this.toast('error', this.i18n.t('pos.toast.badContact')); this.panel.set('customer'); return; }
    this.fitToStock();
    if (this.itemCount()) this.panel.set('payment');
  }

  // ---------- Customer ----------
  customerDetailsChanged() { this.membership.set(null); this.membershipChecked.set(false); this.redeem.set(false); }
  clearCustomer() { this.customerName.set(''); this.customerPhone.set(''); this.customerEmail.set(''); this.customerDetailsChanged(); }
  async lookupMembership() {
    const email = this.customerEmail().trim(), phone = this.customerPhone().trim();
    const keys = [phone && `phone:${phone.replace(/\D/g, '')}`, email && `email:${email.toLowerCase()}`].filter(Boolean);
    if (!keys.length) { this.toast('warn', this.i18n.t('pos.toast.enterContact')); return; }
    this.membershipLoading.set(true);
    try {
      const m = await this.api.membership(email, phone);
      // The cashier may have moved on to another customer while this was loading.
      if (this.customerEmail().trim() !== email || this.customerPhone().trim() !== phone) return;
      if (m.found) {
        if (!this.customerName().trim() && m.name) this.customerName.set(m.name);
        if (!phone && m.phone) this.customerPhone.set(m.phone);
        if (!email && m.email) this.customerEmail.set(m.email);
      }
      this.membership.set(m); this.membershipChecked.set(true);
      void this.local.cacheMembership(m, keys).catch(() => undefined);
    } catch (e) {
      if (!isRetryable(e)) { this.toast('error', errorText(e, this.i18n.t('pos.toast.lookupFailed'))); return; }
      let cached: PosMembershipRecord | undefined;
      for (const k of keys) cached ??= await this.local.getMembership(k).catch(() => undefined);
      this.membership.set(cached ? { ...cached, stale: true } : null); this.membershipChecked.set(!!cached);
      if (!cached) this.toast('warn', this.i18n.t('pos.toast.memberNotCached'));
    } finally { this.membershipLoading.set(false); }
  }

  // ---------- Catalog refresh ----------
  private fetchProducts(page: number, search = '') { return firstValueFrom(this.http.get<PagedResult<Product>>(`${environment.apiUrl}/products`, { params: { page, pageSize: 100, active: true, ...(search && { search }) } })); }

  async refreshCatalog(manual = false) {
    if (this.refreshing()) return;
    // Prices must not move under a ticket that is being rung up; the next refresh after it catches up.
    if (!manual && this.cart().length && this.products().length) return;
    this.refreshing.set(true);
    try {
      this.store.apply(await this.api.config());
      const first = await this.fetchProducts(1);
      const all = new Map(first.items.map(p => [p.id, p]));
      for (let page = 2; page <= first.totalPages; page++) for (const p of (await this.fetchProducts(page)).items) all.set(p.id, p);
      if (!manual && this.cart().length && this.products().length) return;
      // Sales still waiting to sync are not in the store's stock figures yet.
      const waiting = this.waitingToSync();
      const list = [...all.values()].map(p => less(p, waiting));
      this.products.set(list); this.online.set(true);
      if (this.cart().length && this.panel() !== 'payment') this.fitToStock();
      await this.local.replaceProducts(list);
      if (manual) this.toast('ok', this.i18n.t('pos.toast.catalogRefreshed', { n: list.length }));
    } catch (e) {
      if (isRetryable(e)) this.online.set(false);
      if (manual || !this.products().length) this.toast('error', errorText(e, this.i18n.t('pos.toast.catalogFailed')));
    } finally { this.refreshing.set(false); }
  }

  // ---------- Checkout ----------
  async completeSale(payments: PosPaymentLine[]) {
    if (this.saving() || !this.lines().length) return;
    this.saving.set(true);
    const user = this.auth.user();
    const main = payments.reduce((a, b) => b.amount > a.amount ? b : a);
    const sale: PosSaleRecord = {
      transactionId: crypto.randomUUID(), recordedAt: new Date().toISOString(),
      items: this.lines().map(l => ({ productId: l.product.productId, variantId: l.product.variantId, name: l.product.name, image: l.product.primaryImageUrl, unitPrice: l.unitPrice, quantity: l.quantity, discountAmount: l.discount })),
      customerName: this.customerName().trim(), customerPhone: this.customerPhone().trim(), customerEmail: this.customerEmail().trim(), note: this.note().trim(),
      paymentMethod: main.method === CARD ? 'card' : 'cash', payments, discountAmount: this.discount(), redeemPoints: this.redeemed().points, redeemAmount: this.redeemed().amount,
      total: this.total(), tax: this.tax(), shiftId: this.shift.current()?.id ?? null, cashierId: user?.id, cashierName: user ? `${user.firstName} ${user.lastName}`.trim() : undefined, state: 'queued'
    };
    try { await this.local.saveSale(sale); }
    catch (e) { this.saving.set(false); this.toast('error', errorText(e, this.i18n.t('pos.toast.saveFailed'))); return; }

    this.sales.update(list => [...list, sale]);
    const sold = new Map(sale.items.map(i => [i.variantId ?? i.productId, i.quantity]));
    this.products.update(list => list.map(p => less(p, sold)));
    void this.local.replaceProducts(this.products()).catch(() => undefined);
    this.clearTicket();
    this.lastSale.set(sale); this.panel.set('receipt'); this.saving.set(false);
    await this.syncPending();
    if (this.autoPrint()) this.printer.local(this.sales().find(s => s.transactionId === sale.transactionId) ?? sale);
  }
  changeFor(s: PosSaleRecord) { return round((s.payments ?? []).reduce((n, p) => n + Math.max(0, (p.tendered ?? p.amount) - p.amount), 0)); }

  private async replaceSale(sale: PosSaleRecord) {
    await this.local.saveSale(sale);
    this.sales.update(list => list.map(s => s.transactionId === sale.transactionId ? sale : s));
    if (this.lastSale()?.transactionId === sale.transactionId) this.lastSale.set(sale);
  }

  /** Sends waiting sales oldest first. A sale rung up while this runs is picked up by the same pass. */
  async syncPending(manual = false) {
    if (this.syncing()) return;
    if (!navigator.onLine) { if (manual) this.toast('warn', this.i18n.t('pos.toast.youAreOffline')); return; }
    const tried = new Set<string>();
    const next = () => this.sales().filter(s => s.state === 'queued' && !tried.has(s.transactionId)).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))[0];
    if (!next()) { if (manual) this.toast('ok', this.i18n.t('pos.toast.nothingToSync')); return; }
    this.syncing.set(true);
    let sent = 0, points = 0, rejected = 0;
    try {
      try { await this.shift.flush(); }
      catch (e) { if (isRetryable(e)) { this.online.set(false); return; } this.toast('error', errorText(e, this.i18n.t('pos.requestFailed'))); }
      for (let sale = next(); sale; sale = next()) {
        tried.add(sale.transactionId);
        try {
          const r = await this.api.recordSale(sale, this.shift.resolve(sale.shiftId));
          // Contact details are on the server now, so they need not stay on this device.
          await this.replaceSale({ ...sale, state: 'synced', error: undefined, orderId: r.id, orderNumber: r.orderNumber, total: r.total, tax: r.tax, customerPhone: '', customerEmail: '', loyaltyPointsEarned: r.loyaltyPointsEarned });
          this.online.set(true); sent++; points += r.loyaltyPointsEarned;
        } catch (e) {
          const status = (e as { status?: number })?.status;
          // One sale the server cannot process must not hold up the rest.
          if (status === 500) continue;
          if (isRetryable(e)) { if (status !== 401) this.online.set(false); this.toast('warn', this.i18n.t('pos.toast.waitingSession')); break; }
          await this.replaceSale({ ...sale, state: 'needs-review', error: errorText(e, this.i18n.t('pos.requestFailed')) });
          rejected++;
        }
      }
      if (sent) {
        void this.shift.refresh().catch(() => undefined);
        if (sent > 1 || manual || points) this.toast('ok', this.i18n.t('pos.toast.synced', { n: sent }) + (points ? this.i18n.t('pos.toast.pointsAwarded', { n: points }) : ''));
      }
      if (rejected) this.toast('error', this.i18n.t('pos.toast.needReview', { n: rejected }));
    } catch (e) { this.toast('error', errorText(e, this.i18n.t('pos.toast.queueFailed'))); }
    finally { this.syncing.set(false); }
  }
  async retrySale(sale: PosSaleRecord) { await this.replaceSale({ ...sale, state: 'queued', error: undefined }); await this.syncPending(); }
  afterRefund() { void this.shift.refresh().catch(() => undefined); void this.refreshCatalog(); }

  // ---------- Misc ----------
  signOut() {
    const leave = () => this.auth.logout();
    if (this.pendingCount()) this.question.set({ title: this.i18n.t('pos.signOut'), text: this.i18n.t('pos.signOutPending', { n: this.pendingCount() }), confirm: this.i18n.t('pos.signOut'), run: leave });
    else leave();
  }
  toggleFullscreen() { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => undefined); }
  toast(kind: Toast['kind'], text: string, undo?: () => void) {
    const id = ++this.toastSeq;
    this.toasts.update(t => [...t.slice(-2), { id, kind, text, undo }]);
    setTimeout(() => this.dismissToast(id), kind === 'error' || undo ? 6000 : 3500);
  }
  dismissToast(id: number) { this.toasts.update(t => t.filter(x => x.id !== id)); }
  private beep(ok: boolean) {
    if (!untracked(this.sound)) return;
    try {
      const ctx = this.audio ??= new AudioContext();
      const osc = ctx.createOscillator(), gain = ctx.createGain(), end = ctx.currentTime + (ok ? 0.07 : 0.28);
      osc.frequency.value = ok ? 1250 : 220; gain.gain.value = 0.06;
      osc.connect(gain).connect(ctx.destination); osc.start(); osc.stop(end);
    } catch { /* sound is a convenience */ }
  }
  initials(name: string) { return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '?'; }
}

/** Tickets put on hold before products had options know only the product's id. */
function keyed(l: CartLine & { productId?: string }): CartLine { const { productId, ...line } = l; return { ...line, id: l.id ?? productId! }; }
function readJson<T>(storage: Storage, key: string): T | null { try { return JSON.parse(storage.getItem(key) ?? 'null'); } catch { return null; } }
