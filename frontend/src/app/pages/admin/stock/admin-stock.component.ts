import { Subscription } from 'rxjs';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { LiveService } from '../../../core/services/live.service';
import { LowStock, PurchaseOrder, StockMovement, StudioService, Supplier } from '../../../core/services/studio.service';
import { DrawerComponent } from '../ui/drawer.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { IconComponent } from '../ui/icon.component';
import { PaginationComponent } from '../ui/pagination.component';
import { Picked, ProductPickerComponent } from '../ui/product-picker.component';
import { Tone } from '../ui/labels';

type Tab = 'low' | 'history' | 'orders' | 'suppliers';
interface OrderLine { productId: string; variantId: string | null; name: string; quantity: number; unitCost: number; }
interface OrderForm { id: string | null; supplierId: string; expectedAt: string; note: string; items: OrderLine[]; }
export const REASONS = ['Opening stock', 'Online order', 'Sold in store', 'Order cancelled', 'Customer return', 'In-store refund', 'Delivery from supplier', 'Counted again', 'Damaged', 'Lost', 'Import'];
/** Reasons a person can give; the store records the others by itself. */
const BY_HAND = [7, 8, 9];
export const PURCHASE: { label: string; tone: Tone }[] = [{ label: 'Draft', tone: 'neutral' }, { label: 'Ordered', tone: 'info' }, { label: 'Partly received', tone: 'warning' }, { label: 'Received', tone: 'success' }, { label: 'Cancelled', tone: 'danger' }];

/** What is running low, who changed the stock and why, and what is on its way from suppliers. */
@Component({
  selector: 'app-admin-stock', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, templateUrl: './admin-stock.component.html',
  imports: [CurrencyPipe, DatePipe, FormsModule, DrawerComponent, IconComponent, PaginationComponent, ProductPickerComponent]
})
export class AdminStockComponent implements OnInit {
  private api = inject(StudioService); private toast = inject(ToastService); private confirm = inject(ConfirmService); private route = inject(ActivatedRoute); private router = inject(Router);
  readonly tabs: { value: Tab; label: string }[] = [{ value: 'low', label: 'Running low' }, { value: 'history', label: 'History' }, { value: 'orders', label: 'Purchase orders' }, { value: 'suppliers', label: 'Suppliers' }];
  readonly reasons = REASONS; readonly byHand = BY_HAND; readonly statuses = PURCHASE;
  tab = signal<Tab>('low'); loading = signal(true); page = signal(1); pageSize = signal(20); total = signal(0);
  low = signal<LowStock[]>([]); movements = signal<StockMovement[]>([]); orders = signal<PurchaseOrder[]>([]); suppliers = signal<Supplier[]>([]);
  reason = signal<number | null>(null); product = signal<{ id: string; name: string } | null>(null); status = signal<number | null>(null);
  chosen = signal<ReadonlySet<string>>(new Set());
  saving = signal(false);

  constructor() { inject(LiveService).on(['products'], inject(DestroyRef), () => { if (this.tab() === 'low' || this.tab() === 'history') this.load(true); }); }
  ngOnInit() {
    const q = this.route.snapshot.queryParamMap, t = q.get('tab') as Tab;
    if (this.tabs.some(x => x.value === t)) this.tab.set(t);
    if (q.get('product')) { this.tab.set('history'); this.product.set({ id: q.get('product')!, name: q.get('name') ?? 'One product' }); }
    this.loadSuppliers(); this.load();
  }
  go(t: Tab) { this.tab.set(t); this.page.set(1); void this.router.navigate([], { queryParams: { tab: t === 'low' ? null : t }, replaceUrl: true }); this.load(); }
  loadSuppliers() { this.api.suppliers().subscribe({ next: s => this.suppliers.set(s), error: () => undefined }); }
  private request?: Subscription;
  load(quiet = false) {
    this.request?.unsubscribe();
    const tab = this.tab(); if (!quiet) this.loading.set(true);
    const fail = (e: unknown) => { this.loading.set(false); if (!quiet) this.toast.error(e, 'This list could not be loaded.'); };
    const done = () => this.loading.set(false);
    if (tab === 'low') this.request = this.api.low().subscribe({ next: l => { this.low.set(l); done(); }, error: fail });
    else if (tab === 'history') this.request = this.api.movements({ page: this.page(), pageSize: this.pageSize(), productId: this.product()?.id, reason: this.reason() }).subscribe({ next: r => { this.movements.set(r.items); this.total.set(r.totalCount); done(); }, error: fail });
    else if (tab === 'orders') this.request = this.api.purchases({ page: this.page(), pageSize: this.pageSize(), status: this.status() }).subscribe({ next: r => { this.orders.set(r.items); this.total.set(r.totalCount); done(); }, error: fail });
    else this.request = this.api.suppliers().subscribe({ next: s => { this.suppliers.set(s); done(); }, error: fail });
  }
  filter(fn: () => void) { fn(); this.page.set(1); this.load(); }
  key(l: LowStock) { return l.variantId ?? l.productId; }
  toggle(l: LowStock) { this.chosen.update(s => { const n = new Set(s), k = this.key(l); if (!n.delete(k)) n.add(k); return n; }); }
  history(l: { productId: string; name?: string; product?: string }) { this.product.set({ id: l.productId, name: l.name ?? l.product ?? '' }); this.reason.set(null); this.go('history'); }

  // ---- count again, damaged, lost
  adjusting = signal(false); item = signal<Picked | null>(null); counted = signal<number | null>(null); why = signal(7); note = signal('');
  change = computed(() => { const i = this.item(), n = this.counted(); return i && n !== null ? this.why() === 7 ? n - i.stock : -n : 0; });
  openAdjust(l?: LowStock) { this.item.set(l ? { productId: l.productId, variantId: l.variantId ?? null, name: l.name, stock: l.stock, cost: null } : null); this.counted.set(null); this.why.set(7); this.note.set(''); this.adjusting.set(true); }
  number(v: unknown) { return v === '' || v === null || Number.isNaN(+v!) ? null : Math.max(0, Math.round(+v!)); }
  saveAdjust() {
    const i = this.item(); if (!i || !this.change()) return;
    this.saving.set(true);
    this.api.adjust({ productId: i.productId, variantId: i.variantId, change: this.change(), reason: this.why(), note: this.note().trim() || null }).subscribe({
      next: () => { this.saving.set(false); this.adjusting.set(false); this.toast.success(`${i.name}: stock is now ${i.stock + this.change()}.`); this.load(true); },
      error: e => { this.saving.set(false); this.toast.error(e, 'The stock could not be changed.'); }
    });
  }

  // ---- purchase orders
  form = signal<OrderForm | null>(null); viewing = signal<PurchaseOrder | null>(null); arrived = signal<Record<string, number>>({}); updateCost = signal(true);
  formTotal = computed(() => this.form()?.items.reduce((n, i) => n + i.quantity * i.unitCost, 0) ?? 0);
  comingIn = computed(() => Object.values(this.arrived()).reduce((a, b) => a + b, 0));
  newOrder(lines: LowStock[] = []) {
    if (!this.suppliers().length) { this.toast.show('Add a supplier first.', 'error'); this.openSupplier(); return; }
    // Enough for the coming month at last month's pace, and at least back above the warning level.
    this.form.set({ id: null, supplierId: this.suppliers().length === 1 ? this.suppliers()[0].id : '', expectedAt: '', note: '', items: lines.map(l => ({ productId: l.productId, variantId: l.variantId ?? null, name: l.name, quantity: Math.max(1, Math.max(l.sold30, l.threshold * 2) - l.stock - l.onOrder), unitCost: l.cost ?? 0 })) });
  }
  orderChosen() { this.newOrder(this.low().filter(l => this.chosen().has(this.key(l)))); }
  edit(o: PurchaseOrder) { this.viewing.set(null); this.form.set({ id: o.id, supplierId: o.supplierId, expectedAt: o.expectedAt?.slice(0, 10) ?? '', note: o.note ?? '', items: o.items.map(i => ({ productId: i.productId, variantId: i.variantId ?? null, name: i.name, quantity: i.quantity, unitCost: i.unitCost })) }); }
  patch(c: Partial<OrderForm>) { this.form.update(f => f && { ...f, ...c }); }
  addLine(p: Picked) { const f = this.form()!; if (f.items.some(i => i.productId === p.productId && i.variantId === p.variantId)) { this.toast.show('That product is already on the order.', 'error'); return; } this.patch({ items: [...f.items, { productId: p.productId, variantId: p.variantId, name: p.name, quantity: 1, unitCost: p.cost ?? 0 }] }); }
  line(i: number, c: Partial<OrderLine>) { this.patch({ items: this.form()!.items.map((x, k) => k === i ? { ...x, ...c } : x) }); }
  removeLine(i: number) { this.patch({ items: this.form()!.items.filter((_, k) => k !== i) }); }
  saveOrder(place: boolean) {
    const f = this.form(); if (!f) return;
    if (!f.supplierId || !f.items.length || f.items.some(i => !(i.quantity >= 1) || i.unitCost < 0)) { this.toast.show('Choose a supplier and add at least one product with a quantity.', 'error'); return; }
    this.saving.set(true);
    const fail = (e: unknown) => { this.saving.set(false); this.toast.error(e, 'The purchase order could not be saved.'); };
    const done = (o: PurchaseOrder) => { this.saving.set(false); this.form.set(null); this.chosen.set(new Set()); this.toast.success(place ? `${o.number} is ordered.` : `${o.number} saved as a draft.`); if (this.tab() === 'orders') this.load(true); else this.go('orders'); };
    this.api.savePurchase(f.id, { supplierId: f.supplierId, expectedAt: f.expectedAt ? f.expectedAt + 'T00:00:00Z' : null, note: f.note.trim() || null, items: f.items.map(({ name: _, ...i }) => i) })
      .subscribe({ next: o => place && o.status === 0 ? this.api.purchaseStatus(o.id, 1).subscribe({ next: done, error: e => { this.patch({ id: o.id }); fail(e); } }) : done(o), error: fail });
  }
  view(o: PurchaseOrder) { this.viewing.set(o); this.updateCost.set(true); this.arrived.set(Object.fromEntries(o.items.map(i => [i.id, o.status === 1 || o.status === 2 ? i.quantity - i.received : 0]))); }
  setArrived(id: string, v: unknown) { this.arrived.update(a => ({ ...a, [id]: this.number(v) ?? 0 })); }
  async setStatus(o: PurchaseOrder, status: number) {
    if (status === 4 && !await this.confirm.ask({ title: `Cancel ${o.number}?`, message: 'Nothing more is expected from it. What already arrived stays in stock.', confirmLabel: 'Cancel the order', cancelLabel: 'Keep it', danger: true })) return;
    this.saving.set(true);
    this.api.purchaseStatus(o.id, status).subscribe({ next: n => { this.saving.set(false); this.view(n); this.load(true); this.toast.success(status === 1 ? `${o.number} is ordered.` : `${o.number} is cancelled.`); }, error: e => { this.saving.set(false); this.toast.error(e); } });
  }
  receive(o: PurchaseOrder) {
    const lines = Object.entries(this.arrived()).filter(([, n]) => n > 0).map(([itemId, quantity]) => ({ itemId, quantity }));
    this.saving.set(true);
    this.api.receive(o.id, lines, this.updateCost()).subscribe({ next: n => { this.saving.set(false); this.view(n); this.load(true); this.toast.success('Added to the stock.'); }, error: e => { this.saving.set(false); this.toast.error(e, 'The delivery could not be saved.'); } });
  }

  sum(o: PurchaseOrder, k: 'received' | 'quantity') { return o.items.reduce((n, i) => n + i[k], 0); }

  // ---- suppliers
  supplier = signal<Supplier | null>(null);
  openSupplier(s?: Supplier) { this.supplier.set(s ? { ...s } : { id: '', name: '', contactName: '', phone: '', email: '', notes: '' }); }
  patchSupplier(c: Partial<Supplier>) { this.supplier.update(s => s && { ...s, ...c }); }
  saveSupplier() {
    const s = this.supplier(); if (!s?.name.trim()) { this.toast.show('Give the supplier a name.', 'error'); return; }
    this.saving.set(true);
    this.api.saveSupplier({ id: s.id, name: s.name.trim(), contactName: s.contactName?.trim() || null, phone: s.phone?.trim() || null, email: s.email?.trim() || null, notes: s.notes?.trim() || null })
      .subscribe({ next: x => { this.saving.set(false); this.supplier.set(null); this.toast.success(`${x.name} saved.`); this.loadSuppliers(); }, error: e => { this.saving.set(false); this.toast.error(e, 'The supplier could not be saved.'); } });
  }
  async removeSupplier(s: Supplier) {
    if (!await this.confirm.ask({ title: `Delete “${s.name}”?`, message: 'Past purchase orders keep the name.', confirmLabel: 'Delete supplier', danger: true })) return;
    this.api.deleteSupplier(s.id).subscribe({ next: () => { this.toast.success(`${s.name} deleted.`); this.loadSuppliers(); }, error: e => this.toast.error(e, 'The supplier could not be deleted.') });
  }
}
