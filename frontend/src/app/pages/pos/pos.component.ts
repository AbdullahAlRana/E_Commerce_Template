import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Product, PagedResult } from '../../core/models';
import { environment } from '../../../environments/environment';
import { PosLocalStore, PosMembershipRecord, PosSaleRecord } from './pos-local-store';
import { AuthService } from '../../core/services/auth.service';
import { StoreSettingsService } from '../../core/services/store-settings.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/t.pipe';

interface CartLine { productId: string; quantity: number; }
interface PosSaleResult { id: string; orderNumber: string; total: number; tax: number; loyaltyPointsEarned: number; memberPoints: number; }
interface HeldTicket { id: string; label: string; heldAt: string; cart: CartLine[]; customerName: string; customerPhone: string; customerEmail: string; discountMode: 'amount' | 'percent'; discountValue: number; }
interface Toast { id: number; kind: 'ok' | 'warn' | 'error'; text: string; }
type SortKey = 'name' | 'price-asc' | 'price-desc' | 'stock';
type Panel = 'none' | 'payment' | 'customer' | 'held' | 'history' | 'receipt' | 'shortcuts';

const HELD_KEY = 'pos.heldTickets';

@Component({
  selector: 'app-pos', standalone: true,
  imports: [CurrencyPipe, DatePipe, DecimalPipe, FormsModule, RouterLink, TranslatePipe],
  templateUrl: './pos.component.html', styleUrl: './pos.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.dark]': 'dark()' }
})
export class PosComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private local = inject(PosLocalStore);
  private auth = inject(AuthService);
  private store = inject(StoreSettingsService);
  readonly i18n = inject(I18nService);
  private api = `${environment.apiUrl}`;
  private searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  private tenderInput = viewChild<ElementRef<HTMLInputElement>>('tenderInput');
  private clockTimer?: ReturnType<typeof setInterval>;
  private toastSeq = 0;

  // Catalog
  products = signal<Product[]>([]);
  search = signal('');
  category = signal<string>('all');
  sort = signal<SortKey>('name');
  inStockOnly = signal(false);
  view = signal<'grid' | 'list'>((localStorage.getItem('pos.view') as 'grid' | 'list') ?? 'grid');
  page = signal(1);
  readonly pageSize = 24;

  // Ticket
  cart = signal<CartLine[]>([]);
  lastAddedId = signal<string | null>(null);
  discountMode = signal<'amount' | 'percent'>('amount');
  discountValue = signal(0);
  customerName = signal('');
  customerPhone = signal('');
  customerEmail = signal('');
  membership = signal<PosMembershipRecord | null>(null);
  membershipChecked = signal(false);
  membershipLoading = signal(false);

  // Payment
  paymentMethod = signal<'cash' | 'card'>('cash');
  cardConfirmed = signal(false);
  tendered = signal<number | null>(null);

  // State
  sales = signal<PosSaleRecord[]>([]);
  held = signal<HeldTicket[]>(this.readHeld());
  panel = signal<Panel>('none');
  lastSale = signal<PosSaleRecord | null>(null);
  lastChange = signal(0);
  historyQuery = signal('');
  historyFilter = signal<'all' | 'queued' | 'synced' | 'needs-review'>('all');
  online = signal(navigator.onLine);
  taxRate = signal(this.store.settings().taxRate);
  currencyCode = signal(this.store.settings().currency);
  taxLabel = signal(this.store.settings().taxLabel);
  loyaltySpend = signal(this.store.settings().loyaltySpendPerPoint);
  lowStock = signal(this.store.settings().lowStockThreshold);
  receiptFooter = signal(this.store.settings().receiptFooter ?? '');
  storeName = signal(this.store.settings().storeName);
  loading = signal(true);
  saving = signal(false);
  syncing = signal(false);
  dark = signal(localStorage.getItem('pos.theme') === 'dark');
  now = signal(new Date());
  toasts = signal<Toast[]>([]);

  constructor() {
    effect(() => localStorage.setItem('pos.view', this.view()));
    effect(() => localStorage.setItem('pos.theme', this.dark() ? 'dark' : 'light'));
    effect(() => localStorage.setItem(HELD_KEY, JSON.stringify(this.held())));
  }

  // ---------- Derived catalog ----------
  categories = computed(() => {
    const counts = new Map<string, number>();
    for (const p of this.products()) { const c = p.categoryName || this.i18n.t('pos.uncategorized'); counts.set(c, (counts.get(c) ?? 0) + 1); }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }));
  });
  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const cat = this.category();
    let list = this.products().filter(p => p.isActive !== false);
    if (cat !== 'all') list = list.filter(p => (p.categoryName || this.i18n.t('pos.uncategorized')) === cat);
    if (this.inStockOnly()) list = list.filter(p => p.stockQuantity > 0);
    if (q) list = list.filter(p => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || (p.brandName ?? '').toLowerCase().includes(q) || (p.categoryName ?? '').toLowerCase().includes(q));
    const sorted = [...list];
    switch (this.sort()) {
      case 'price-asc': sorted.sort((a, b) => a.effectivePrice - b.effectivePrice); break;
      case 'price-desc': sorted.sort((a, b) => b.effectivePrice - a.effectivePrice); break;
      case 'stock': sorted.sort((a, b) => b.stockQuantity - a.stockQuantity); break;
      default: sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
    return sorted;
  });
  pageCount = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  currentPage = computed(() => Math.min(this.page(), this.pageCount()));
  visibleProducts = computed(() => { const s = (this.currentPage() - 1) * this.pageSize; return this.filtered().slice(s, s + this.pageSize); });
  cartQty = computed(() => new Map(this.cart().map(l => [l.productId, l.quantity])));

  // ---------- Derived ticket ----------
  lines = computed(() => {
    const products = new Map(this.products().map(p => [p.id, p]));
    return this.cart().flatMap(line => {
      const product = products.get(line.productId);
      return product ? [{ ...line, product, unitPrice: product.effectivePrice, lineTotal: product.effectivePrice * line.quantity, savings: product.discountPrice != null ? (product.price - product.effectivePrice) * line.quantity : 0 }] : [];
    });
  });
  subtotal = computed(() => round(this.lines().reduce((s, l) => s + l.lineTotal, 0)));
  itemSavings = computed(() => round(this.lines().reduce((s, l) => s + l.savings, 0)));
  discount = computed(() => {
    const v = Math.max(0, Number(this.discountValue()) || 0);
    const raw = this.discountMode() === 'percent' ? this.subtotal() * Math.min(v, 100) / 100 : v;
    return round(Math.min(raw, this.subtotal()));
  });
  tax = computed(() => round((this.subtotal() - this.discount()) * this.taxRate()));
  total = computed(() => round(this.subtotal() - this.discount() + this.tax()));
  itemCount = computed(() => this.cart().reduce((s, l) => s + l.quantity, 0));
  change = computed(() => round(Math.max(0, (this.tendered() ?? 0) - this.total())));
  tenderShort = computed(() => this.paymentMethod() === 'cash' && this.tendered() != null && (this.tendered() ?? 0) < this.total());
  quickCash = computed(() => {
    const t = this.total(); if (t <= 0) return [];
    const set = new Set<number>([Math.ceil(t)]);
    for (const step of [5, 10, 20, 50, 100]) set.add(Math.ceil(t / step) * step);
    return [...set].filter(v => v >= t).sort((a, b) => a - b).slice(0, 4);
  });
  canCharge = computed(() => !!this.itemCount() && !this.saving()
    && (this.paymentMethod() === 'card' ? this.cardConfirmed() : !this.tenderShort()));

  // ---------- Derived sales ----------
  pendingCount = computed(() => this.sales().filter(s => s.state === 'queued').length);
  reviewCount = computed(() => this.sales().filter(s => s.state === 'needs-review').length);
  todaySales = computed(() => { const d = new Date().toDateString(); return this.sales().filter(s => new Date(s.recordedAt).toDateString() === d); });
  todayStats = computed(() => {
    const list = this.todaySales();
    const revenue = list.reduce((s, x) => s + x.total, 0);
    const cash = list.filter(x => x.paymentMethod === 'cash').reduce((s, x) => s + x.total, 0);
    return { count: list.length, revenue, cash, card: revenue - cash, avg: list.length ? revenue / list.length : 0 };
  });
  historyList = computed(() => {
    const q = this.historyQuery().trim().toLowerCase();
    const f = this.historyFilter();
    return [...this.sales()]
      .filter(s => f === 'all' || s.state === f)
      .filter(s => !q || (s.orderNumber ?? '').toLowerCase().includes(q) || s.transactionId.toLowerCase().includes(q) || (s.customerName ?? '').toLowerCase().includes(q) || s.items.some(i => i.name.toLowerCase().includes(q)))
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  });

  // ---------- Lifecycle ----------
  async ngOnInit() {
    this.clockTimer = setInterval(() => this.now.set(new Date()), 30_000);
    try {
      this.products.set(await this.local.getProducts());
      this.sales.set(await this.local.getSales());
    } catch (e) { this.toast('error', this.message(e, this.i18n.t('pos.toast.storage'))); }
    this.loading.set(false);
    if (this.online()) { await this.refreshCatalog(); await this.syncPending(); }
    this.focusSearch();
  }
  ngOnDestroy() { clearInterval(this.clockTimer); }

  // ---------- Keyboard ----------
  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    if (e.key === 'Escape') { if (this.panel() !== 'none') { e.preventDefault(); this.closePanel(); } else if (this.search()) this.setSearch(''); return; }
    if (e.key === 'F2' || (e.key === '/' && !typing)) { e.preventDefault(); this.closePanel(); this.focusSearch(); return; }
    if (e.key === 'F4') { e.preventDefault(); this.holdTicket(); return; }
    if (e.key === 'F6') { e.preventDefault(); this.openPanel('held'); return; }
    if (e.key === 'F7') { e.preventDefault(); this.openPanel('customer'); return; }
    if (e.key === 'F8') { e.preventDefault(); this.openPanel('history'); return; }
    if (e.key === 'F9' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      if (this.panel() === 'payment') void this.completeSale(); else this.openPayment();
      return;
    }
    if (e.key === '?' && !typing) { e.preventDefault(); this.openPanel('shortcuts'); }
  }

  // ---------- Catalog actions ----------
  setSearch(v: string) { this.search.set(v); this.page.set(1); }
  setCategory(c: string) { this.category.set(c); this.page.set(1); }
  changePage(p: number) { this.page.set(Math.max(1, Math.min(this.pageCount(), p))); }
  focusSearch() { setTimeout(() => this.searchInput()?.nativeElement.focus(), 0); }

  scan() {
    const code = this.search().trim().toLowerCase();
    if (!code) return;
    const exact = this.products().find(p => p.sku.toLowerCase() === code || p.slug.toLowerCase() === code);
    const product = exact ?? (this.filtered().length === 1 ? this.filtered()[0] : undefined);
    if (product) { if (this.add(product)) this.setSearch(''); }
    else this.toast('warn', this.i18n.t('pos.toast.noMatch', { q: this.search().trim() }));
  }

  add(product: Product): boolean {
    if (product.stockQuantity < 1) { this.toast('warn', this.i18n.t('pos.toast.outOfStock', { name: product.name })); return false; }
    const inCart = this.cartQty().get(product.id) ?? 0;
    if (inCart >= product.stockQuantity) { this.toast('warn', this.i18n.t('pos.toast.onlyN', { n: product.stockQuantity, name: product.name })); return false; }
    this.cart.update(lines => inCart
      ? lines.map(l => l.productId === product.id ? { ...l, quantity: l.quantity + 1 } : l)
      : [...lines, { productId: product.id, quantity: 1 }]);
    this.lastAddedId.set(product.id);
    setTimeout(() => { if (this.lastAddedId() === product.id) this.lastAddedId.set(null); }, 700);
    return true;
  }
  changeQuantity(id: string, amount: number) { const l = this.cart().find(x => x.productId === id); if (l) this.setQuantity(id, l.quantity + amount); }
  setQuantity(id: string, value: number) {
    const product = this.products().find(p => p.id === id);
    const q = Math.floor(Number(value) || 0);
    if (q < 1) { this.remove(id); return; }
    const max = Math.min(999, product?.stockQuantity ?? 999);
    if (q > max) this.toast('warn', this.i18n.t('pos.toast.onlyAvailable', { n: max }));
    this.cart.update(lines => lines.map(l => l.productId === id ? { ...l, quantity: Math.min(q, max) } : l));
  }
  remove(id: string) { this.cart.update(lines => lines.filter(l => l.productId !== id)); }
  clearCart() {
    this.cart.set([]); this.discountValue.set(0); this.discountMode.set('amount');
    this.customerName.set(''); this.customerPhone.set(''); this.customerEmail.set('');
    this.membership.set(null); this.membershipChecked.set(false);
    this.cardConfirmed.set(false); this.tendered.set(null); this.paymentMethod.set('cash');
  }
  voidTicket() { if (this.cart().length && confirm(this.i18n.t('pos.confirmVoid'))) { this.clearCart(); this.toast('ok', this.i18n.t('pos.toast.voided')); } }

  // ---------- Discount ----------
  setDiscount(mode: 'amount' | 'percent', value: number) {
    if (!this.isAdmin()) { this.toast('error', this.i18n.t('pos.toast.adminDiscount')); return; }
    this.discountMode.set(mode); this.discountValue.set(Math.max(0, Number(value) || 0));
  }

  // ---------- Held tickets ----------
  holdTicket() {
    if (!this.cart().length) { this.toast('warn', this.i18n.t('pos.toast.nothingToHold')); return; }
    const n = this.held().length + 1;
    const ticket: HeldTicket = {
      id: crypto.randomUUID(), heldAt: new Date().toISOString(), cart: this.cart(),
      label: this.customerName().trim() || this.i18n.t('pos.ticketN', { n }),
      customerName: this.customerName(), customerPhone: this.customerPhone(), customerEmail: this.customerEmail(),
      discountMode: this.discountMode(), discountValue: this.discountValue()
    };
    this.held.update(h => [ticket, ...h]);
    this.clearCart(); this.closePanel();
    this.toast('ok', this.i18n.t('pos.toast.held', { label: ticket.label }));
  }
  recallTicket(t: HeldTicket) {
    if (this.cart().length) this.holdTicket();
    this.cart.set(t.cart); this.customerName.set(t.customerName); this.customerPhone.set(t.customerPhone); this.customerEmail.set(t.customerEmail);
    this.discountMode.set(t.discountMode); this.discountValue.set(t.discountValue);
    this.held.update(h => h.filter(x => x.id !== t.id));
    this.closePanel(); this.toast('ok', this.i18n.t('pos.toast.recalled', { label: t.label }));
  }
  discardHeld(t: HeldTicket) { this.held.update(h => h.filter(x => x.id !== t.id)); }
  heldTotal(t: HeldTicket) { const m = new Map(this.products().map(p => [p.id, p])); return t.cart.reduce((s, l) => s + (m.get(l.productId)?.effectivePrice ?? 0) * l.quantity, 0); }
  heldCount(t: HeldTicket) { return t.cart.reduce((s, l) => s + l.quantity, 0); }
  private readHeld(): HeldTicket[] { try { return JSON.parse(localStorage.getItem(HELD_KEY) ?? '[]'); } catch { return []; } }

  // ---------- Panels ----------
  openPanel(p: Panel) { this.panel.set(p); }
  closePanel() { const was = this.panel(); this.panel.set('none'); if (was === 'receipt' || was === 'payment') this.focusSearch(); }
  openPayment() {
    if (!this.itemCount()) { this.toast('warn', this.i18n.t('pos.toast.addItems')); return; }
    this.tendered.set(null); this.cardConfirmed.set(false);
    this.panel.set('payment');
    setTimeout(() => this.tenderInput()?.nativeElement.focus(), 50);
  }
  keypad(key: string) {
    const cur = this.tendered() == null ? '' : String(this.tendered());
    let next = cur;
    if (key === 'C') next = '';
    else if (key === '⌫') next = cur.slice(0, -1);
    else if (key === '.') next = cur.includes('.') ? cur : (cur || '0') + '.';
    else next = cur + key;
    if (/\.\d{3,}$/.test(next)) return;
    this.tendered.set(next === '' ? null : Number(next.endsWith('.') ? next.slice(0, -1) : next));
  }

  // ---------- Customer / membership ----------
  customerDetailsChanged() { this.membership.set(null); this.membershipChecked.set(false); }
  async lookupMembership() {
    const email = this.customerEmail().trim();
    const phone = this.customerPhone().trim();
    const contacts = [this.membershipKey(email), this.membershipKey(phone)].filter(Boolean);
    if (!contacts.length) { this.toast('warn', this.i18n.t('pos.toast.enterContact')); return; }
    this.membershipLoading.set(true);
    try {
      if (!navigator.onLine) {
        const cached = await this.local.getMembership(contacts[0]) ?? (contacts.length > 1 ? await this.local.getMembership(contacts[1]) : undefined);
        this.membership.set(cached ? { ...cached, stale: true } : null);
        this.membershipChecked.set(true);
        if (!cached) this.toast('warn', this.i18n.t('pos.toast.memberNotCached'));
        return;
      }
      let params = new HttpParams();
      if (email) params = params.set('email', email);
      if (phone) params = params.set('phone', phone);
      const result = await firstValueFrom(this.http.get<PosMembershipRecord>(`${this.api}/pos/membership`, { params }));
      this.membership.set(result); this.membershipChecked.set(true);
      await this.local.cacheMembership(result, contacts);
      if (result.found) {
        if (!this.customerName().trim() && result.name) this.customerName.set(result.name);
        if (!phone && result.phone) this.customerPhone.set(result.phone);
        if (!email && result.email) this.customerEmail.set(result.email);
        this.toast('ok', this.i18n.t('pos.toast.memberFound', { n: result.points }));
      } else this.toast('ok', this.i18n.t('pos.toast.noMember'));
    } catch (e) {
      this.membership.set(null); this.membershipChecked.set(false);
      this.toast('error', this.message(e, this.i18n.t('pos.toast.lookupFailed')));
    } finally { this.membershipLoading.set(false); }
  }
  clearCustomer() { this.customerName.set(''); this.customerPhone.set(''); this.customerEmail.set(''); this.customerDetailsChanged(); }
  private membershipKey(contact: string) {
    if (!contact) return '';
    return contact.includes('@') ? `email:${contact.trim().toLowerCase()}` : `phone:${contact.replace(/\D/g, '')}`;
  }

  // ---------- Connectivity ----------
  @HostListener('window:online') onOnline() { this.online.set(true); this.toast('ok', this.i18n.t('pos.toast.backOnline')); void this.refreshCatalog().then(() => this.syncPending()); }
  @HostListener('window:offline') onOffline() { this.online.set(false); this.toast('warn', this.i18n.t('pos.toast.offline')); }

  async refreshCatalog(manual = false) {
    if (!navigator.onLine) { if (manual) this.toast('warn', this.i18n.t('pos.toast.youAreOffline')); return; }
    try {
      const c = await firstValueFrom(this.http.get<{ taxRate: number; currency: string; taxLabel?: string; loyaltySpendPerPoint?: number; lowStockThreshold?: number; receiptFooter?: string | null; storeName?: string }>(`${this.api}/pos/config`));
      this.taxRate.set(c.taxRate); this.currencyCode.set(c.currency);
      if (c.taxLabel) this.taxLabel.set(c.taxLabel);
      if (c.loyaltySpendPerPoint) this.loyaltySpend.set(c.loyaltySpendPerPoint);
      if (c.lowStockThreshold != null) this.lowStock.set(c.lowStockThreshold);
      this.receiptFooter.set(c.receiptFooter ?? '');
      if (c.storeName) this.storeName.set(c.storeName);
      const first = await firstValueFrom(this.http.get<PagedResult<Product>>(`${this.api}/products`, { params: { page: 1, pageSize: 100, active: true } }));
      const all = [...(first?.items ?? [])];
      for (let page = 2; page <= (first?.totalPages ?? 1); page++) {
        const r = await firstValueFrom(this.http.get<PagedResult<Product>>(`${this.api}/products`, { params: { page, pageSize: 100, active: true } }));
        all.push(...(r?.items ?? []));
      }
      this.products.set(all);
      await this.local.cacheProducts(all);
      if (manual) this.toast('ok', this.i18n.t('pos.toast.catalogRefreshed', { n: all.length }));
    } catch (e) {
      if (!this.products().length || manual) this.toast('error', this.message(e, this.i18n.t('pos.toast.catalogFailed')));
    }
  }

  // ---------- Checkout ----------
  async completeSale() {
    if (this.saving() || !this.lines().length) return;
    if (this.discount() > 0 && !this.isAdmin()) { this.toast('error', this.i18n.t('pos.toast.adminDiscount')); return; }
    if (this.paymentMethod() === 'card' && !this.cardConfirmed()) { this.toast('error', this.i18n.t('pos.toast.confirmCard')); return; }
    if (this.tenderShort()) { this.toast('error', this.i18n.t('pos.toast.cashShort')); return; }
    this.saving.set(true);
    const sale: PosSaleRecord = {
      transactionId: crypto.randomUUID(), recordedAt: new Date().toISOString(),
      items: this.lines().map(l => ({ productId: l.productId, name: l.product.name, image: l.product.primaryImageUrl, unitPrice: l.unitPrice, quantity: l.quantity })),
      customerName: this.customerName().trim(), customerPhone: this.customerPhone().trim(), customerEmail: this.customerEmail().trim(),
      paymentMethod: this.paymentMethod(), discountAmount: this.discount(), total: this.total(), tax: this.tax(), state: 'queued'
    };
    const change = this.paymentMethod() === 'cash' && this.tendered() != null ? this.change() : 0;
    try {
      await this.local.saveSale(sale);
      this.sales.update(list => [...list, sale]);
      const qty = new Map(sale.items.map(i => [i.productId, i.quantity]));
      const updated = this.products().map(p => qty.has(p.id) ? { ...p, stockQuantity: Math.max(0, p.stockQuantity - qty.get(p.id)!) } : p);
      this.products.set(updated);
      try { await this.local.cacheProducts(updated); } catch { /* sale itself is persisted */ }
      this.clearCart();
      this.lastSale.set(sale); this.lastChange.set(change);
      this.panel.set('receipt');
      this.saving.set(false);
      if (this.online()) await this.syncPending();
      else this.toast('warn', this.i18n.t('pos.toast.savedOffline', { id: sale.transactionId.slice(0, 8).toUpperCase() }));
    } catch (e) {
      this.toast('error', this.message(e, this.i18n.t('pos.toast.saveFailed')));
      this.saving.set(false);
    }
  }

  async syncPending() {
    if (!navigator.onLine || this.syncing()) return;
    this.online.set(true); this.syncing.set(true);
    try {
      const pending = (await this.local.getSales()).filter(s => s.state === 'queued');
      if (!pending.length) return;
      for (const sale of pending) {
        try {
          const result = await firstValueFrom(this.http.post<PosSaleResult>(`${this.api}/pos/sales`, {
            transactionId: sale.transactionId,
            items: sale.items.map(i => ({ productId: i.productId, quantity: i.quantity, expectedUnitPrice: i.unitPrice })),
            paymentMethod: sale.paymentMethod === 'cash' ? 5 : 6,
            discountAmount: sale.discountAmount,
            customerName: sale.customerName || null, customerPhone: sale.customerPhone || null, customerEmail: sale.customerEmail || null,
            recordedAt: sale.recordedAt
          }));
          const saved: PosSaleRecord = { ...sale, state: 'synced', orderNumber: result?.orderNumber, total: result?.total ?? sale.total, tax: result?.tax ?? sale.tax, customerPhone: '', customerEmail: '', loyaltyPointsEarned: result?.loyaltyPointsEarned ?? 0 };
          await this.local.saveSale(saved);
          this.sales.update(list => list.map(s => s.transactionId === sale.transactionId ? saved : s));
          if (this.lastSale()?.transactionId === sale.transactionId) this.lastSale.set(saved);
        } catch (e: any) {
          const status = e?.status ?? 0;
          if (!status || status === 401 || status >= 500) {
            if (!status || status >= 500) this.online.set(false);
            this.toast('warn', this.i18n.t('pos.toast.waitingSession'));
            break;
          }
          const failed: PosSaleRecord = { ...sale, state: 'needs-review', error: e?.error?.message ?? 'The store could not accept this sale.' };
          await this.local.saveSale(failed);
          this.sales.update(list => list.map(s => s.transactionId === sale.transactionId ? failed : s));
          await this.refreshCatalog();
        }
      }
      const remaining = (await this.local.getSales()).filter(s => s.state === 'queued').length;
      if (!remaining && !this.reviewCount()) {
        const awarded = this.sales().filter(s => pending.some(p => p.transactionId === s.transactionId)).reduce((sum, s) => sum + (s.loyaltyPointsEarned ?? 0), 0);
        this.toast('ok', this.i18n.t('pos.toast.synced', { n: pending.length }) + (awarded ? this.i18n.t('pos.toast.pointsAwarded', { n: awarded }) : ''));
      } else if (this.reviewCount()) this.toast('error', this.i18n.t('pos.toast.needReview', { n: this.reviewCount() }));
    } catch (e) { this.toast('error', this.message(e, this.i18n.t('pos.toast.queueFailed'))); }
    finally { this.syncing.set(false); }
  }

  // ---------- Receipt ----------
  printSale(sale: PosSaleRecord, change = 0) {
    const popup = window.open('', '_blank', 'width=420,height=720');
    if (!popup) { this.toast('error', this.i18n.t('pos.toast.popups')); return; }
    const ent: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = (v: string) => v.replace(/[&<>"']/g, c => ent[c]);
    const money = (v: number) => new Intl.NumberFormat(this.i18n.lang().code, { style: 'currency', currency: this.currencyCode() }).format(v);
    const t = (k: string) => esc(this.i18n.t(k));
    const sub = sale.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    const rows = sale.items.map(i => `<tr><td>${esc(i.name)}<br><small>${i.quantity} × ${money(i.unitPrice)}</small></td><td>${money(i.unitPrice * i.quantity)}</td></tr>`).join('');
    popup.document.write(`<!doctype html><html lang="${this.i18n.lang().code}" dir="${this.i18n.lang().dir}"><head><meta charset="utf-8"><title>Receipt ${esc(sale.orderNumber ?? sale.transactionId.slice(0, 8))}</title><style>body{font:13px ui-monospace,Menlo,monospace;max-width:320px;margin:20px auto;color:#111}header{text-align:center;margin-bottom:14px}h1{font:800 22px system-ui;margin:0}p{margin:3px 0;color:#444}table{width:100%;border-collapse:collapse;margin:10px 0}td{padding:6px 0;border-bottom:1px dashed #bbb;vertical-align:top}td:last-child{text-align:end;white-space:nowrap}small{color:#666}.t td{border:0;padding:3px 0}.g td{font-weight:700;font-size:16px;border-top:2px solid #111;padding-top:8px}footer{text-align:center;margin-top:18px;font-size:11px}</style></head><body><header><h1>${esc(this.storeName())}</h1><p>${t('receipt.title')}</p><p>${esc(sale.orderNumber ?? this.i18n.t('pos.offlineReceipt', { id: sale.transactionId.slice(0, 8).toUpperCase() }))}</p><p>${new Date(sale.recordedAt).toLocaleString(this.i18n.lang().code)}</p>${sale.customerName ? `<p>${t('receipt.customer')}: ${esc(sale.customerName)}</p>` : ''}</header><table>${rows}</table><table><tr class="t"><td>${t('pos.subtotal')}</td><td>${money(sub)}</td></tr>${sale.discountAmount ? `<tr class="t"><td>${t('pos.discount')}</td><td>−${money(sale.discountAmount)}</td></tr>` : ''}<tr class="t"><td>${esc(this.taxLabel())}</td><td>${money(sale.tax)}</td></tr><tr class="g"><td>${t('pos.total')}</td><td>${money(sale.total)}</td></tr><tr class="t"><td>${t('receipt.paidBy')}</td><td>${sale.paymentMethod === 'cash' ? t('pos.cash') : t('pos.card')}</td></tr>${change ? `<tr class="t"><td>${t('receipt.change')}</td><td>${money(change)}</td></tr>` : ''}${sale.loyaltyPointsEarned ? `<tr class="t"><td>${t('receipt.points')}</td><td>+${sale.loyaltyPointsEarned}</td></tr>` : ''}</table>${this.receiptFooter() ? `<footer>${esc(this.receiptFooter())}</footer>` : ''}<script>window.onload=()=>{window.print()}</script></body></html>`);
    popup.document.close();
  }

  // ---------- Misc ----------
  toggleFullscreen() { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.(); }
  toast(kind: Toast['kind'], text: string) {
    const id = ++this.toastSeq;
    this.toasts.update(t => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => this.dismissToast(id), kind === 'error' ? 6000 : 3500);
  }
  dismissToast(id: number) { this.toasts.update(t => t.filter(x => x.id !== id)); }
  initials(name: string) { return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '?'; }
  saleItemCount(s: PosSaleRecord) { return s.items.reduce((n, i) => n + i.quantity, 0); }
  isAdmin() { return this.auth.isAdmin; }
  private message(e: unknown, fallback: string) { return e instanceof Error ? e.message : fallback; }
}

function round(n: number) { return Math.round(n * 100) / 100; }
