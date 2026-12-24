import { Subscription } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { allPages } from '../../../core/services/all-pages';
import { StoreSettingsService, moneyText } from '../../../core/services/store-settings.service';
import { LiveService } from '../../../core/services/live.service';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal, DestroyRef, LOCALE_ID } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { saveFile, today } from '../../../shared/save-file';
import { StudioService } from '../../../core/services/studio.service';
import { OrderService } from '../../../core/services/order.service';
import { DeliveryPartnerService } from '../../../core/services/delivery-partner.service';
import { DeliveryPartner, Order, ReturnRequest } from '../../../core/models';
import { IconComponent } from '../ui/icon.component';
import { DrawerComponent } from '../ui/drawer.component';
import { PaginationComponent } from '../ui/pagination.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { OnlinePaymentsComponent } from './online-payments.component';
import { ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES, debounce, initials, orderStatus, paymentStatus, returnStatus } from '../ui/labels';
import { StudioEvents } from '../studio-events';
import { AuthService } from '../../../core/services/auth.service';

/** Normal fulfilment path shown as a timeline in the order panel. */
const FLOW = [0, 1, 2, 3, 7, 4];

/** ISO instant → local datetime-local input value. */
const toLocalInput = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

interface DeliveryDraft { partnerId: string; manName: string; manPhone: string; tracking: string; expected: string; deliveredTo: string; }
interface PickupDraft { partnerId: string; manName: string; manPhone: string; }

@Component({
  selector: 'app-admin-orders',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule, IconComponent, DrawerComponent, PaginationComponent, OnlinePaymentsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-orders.component.html'
})
export class AdminOrdersComponent implements OnInit {
  private svc = inject(OrderService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private events = inject(StudioEvents);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  readonly auth = inject(AuthService);
  private partnersSvc = inject(DeliveryPartnerService);

  items = signal<Order[]>([]);
  total = signal(0);
  loading = signal(true);
  counts = signal<Record<string, number>>({});
  status = signal<number | null>(null);
  search = signal('');
  page = signal(1);
  pageSize = signal(20);

  open = signal<Order | null>(null);
  draftStatus = signal(0);
  draftPayment = signal(0);
  saving = signal(false);
  dirty = computed(() => { const o = this.open(); return !!o && (o.status !== this.draftStatus() || o.paymentStatus !== this.draftPayment()); });

  partners = signal<DeliveryPartner[]>([]);
  deliveryDraft = signal<DeliveryDraft>({ partnerId: '', manName: '', manPhone: '', tracking: '', expected: '', deliveredTo: '' });
  savingDelivery = signal(false);
  deliveryDirty = computed(() => {
    const o = this.open(); if (!o) return false;
    const d = this.deliveryDraft();
    return d.partnerId !== (o.deliveryPartnerId ?? '') || d.manName !== (o.deliveryManName ?? '') || d.manPhone !== (o.deliveryManPhone ?? '')
      || d.tracking !== (o.trackingNumber ?? '') || d.expected !== toLocalInput(o.expectedDeliveryAt) || d.deliveredTo !== (o.deliveredTo ?? '');
  });
  pickupDrafts = signal<Record<string, PickupDraft>>({});
  returnBusy = signal<string | null>(null);
  returnStatus = returnStatus;

  readonly statuses = computed(() => this.auth.isAdmin ? ORDER_STATUSES : ORDER_STATUSES.filter(s => s.value !== 6));
  readonly payments = computed(() => this.auth.isAdmin ? PAYMENT_STATUSES : PAYMENT_STATUSES.filter(p => p.value !== 3));
  readonly methods = PAYMENT_METHODS;
  orderStatus = orderStatus; paymentStatus = paymentStatus; initials = initials;
  tabs = computed(() => [{ value: null as number | null, label: 'All', count: this.counts()['All'] ?? 0 }, ...ORDER_STATUSES.map(s => ({ value: s.value as number | null, label: s.label, count: this.counts()[s.key] ?? 0 }))]);
  timeline = computed(() => {
    const o = this.open(); if (!o) return [];
    const closed = o.status === 5 || o.status === 6;
    const reached = closed ? -1 : FLOW.indexOf(o.status);
    return FLOW.map((s, i) => ({ ...orderStatus(s), done: i <= reached, current: i === reached }));
  });
  private searchLater = debounce(() => { this.page.set(1); this.load(); }, 300);

  private destroy = inject(DestroyRef);
  private store = inject(StoreSettingsService);
  private locale = inject(LOCALE_ID);
  constructor() { inject(LiveService).on(['orders', 'returns'], this.destroy, () => { this.load(); this.loadCounts(); this.refetch(); }); }
  ngOnInit() {
    this.loadCounts();
    let first = true;
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(q => { if (first || q.keys.length) this.follow(q, first); first = false; });
    this.studio.courier().subscribe({ next: c => this.courier.set(c.name), error: () => undefined });
    allPages(p => this.partnersSvc.getAll(p)).subscribe({ next: list => this.partners.set(list.filter(p => p.isActive)), error: () => undefined });
  }
  /** Links and the command palette: ?status= shows one tab, ?open= one order. Also while the page is already open. */
  private follow(q: ParamMap, first: boolean) {
    if (q.has('status')) { this.status.set(+q.get('status')!); this.search.set(''); this.page.set(1); }
    if (first || q.has('status')) this.load();
    const id = q.get('open');
    if (id) this.svc.get(id).subscribe({ next: o => this.show(o), error: () => this.toast.show('That order could not be found.', 'error') });
    if (q.keys.length) this.router.navigate([], { queryParams: {}, replaceUrl: true });
  }

  private request?: Subscription;
  load() {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.request = this.svc.all(this.page(), this.pageSize(), this.status(), this.search()).subscribe({
      next: r => { this.items.set(r.items); this.total.set(r.totalCount); this.loading.set(false); },
      error: err => { this.loading.set(false); this.toast.error(err, 'Orders could not be loaded.'); }
    });
  }
  private studio = inject(StudioService);
  courier = signal<string | null>(null);
  async book(o: Order) {
    const name = this.courier()!;
    if (!await this.confirm.ask({ title: `Send ${o.orderNumber} to ${name}?`, message: `${name} gets the customer’s name, phone number and address, and comes to pick up the parcel.`, confirmLabel: 'Send' })) return;
    this.savingDelivery.set(true);
    this.studio.sendToCourier(o.id).subscribe({ next: n => { this.savingDelivery.set(false); this.show({ ...o, ...n }); this.load(); this.toast.success(`${name} has the parcel. Tracking number: ${n.trackingNumber}.`); }, error: e => { this.savingDelivery.set(false); this.toast.error(e, `${name} could not take the parcel.`); } });
  }
  loadCounts() { this.svc.statusCounts().subscribe({ next: c => this.counts.set(c), error: () => undefined }); }
  setTab(v: number | null) { this.status.set(v); this.page.set(1); this.load(); }
  onSearch(v: string) { this.search.set(v); this.searchLater(); }
  goTo(p: number) { this.page.set(p); this.load(); }
  setPageSize(s: number) { this.pageSize.set(s); this.page.set(1); this.load(); }

  show(o: Order) {
    this.open.set(o); this.draftStatus.set(o.status); this.draftPayment.set(o.paymentStatus);
    this.initDelivery(o);
    // List rows already carry the customer; refresh to get the full record.
    this.refetch();
  }
  /** Reads the open order again, so amounts and steps are those of this moment. */
  private refetch() {
    const id = this.open()?.id;
    if (id) this.svc.get(id).subscribe({ next: full => { if (this.open()?.id === id && !this.saving() && !this.savingDelivery()) this.apply(full); }, error: () => undefined });
  }
  /** Shows a newer version of the open order. Fields somebody is editing keep what they typed; the others follow. */
  private apply(full: Order) {
    const o = this.open(); if (!o) return;
    const merged = { ...o, ...full, customerName: full.customerName ?? o.customerName, customerEmail: full.customerEmail ?? o.customerEmail };
    const status = this.draftStatus() === o.status, payment = this.draftPayment() === o.paymentStatus, delivery = !this.deliveryDirty(), pickups = this.pickupDrafts();
    this.open.set(merged);
    if (status) this.draftStatus.set(merged.status);
    if (payment) this.draftPayment.set(merged.paymentStatus);
    if (delivery) this.initDelivery(merged); else this.pickupDrafts.set(this.pickupsOf(merged));
    // A pickup that is being filled in for a return still waiting for it.
    this.pickupDrafts.update(now => ({ ...now, ...Object.fromEntries((merged.returns ?? []).filter(r => (r.status === 0 || r.status === 1) && pickups[r.id] && o.returns?.some(x => x.id === r.id)).map(r => [r.id, pickups[r.id]])) }));
    this.items.update(list => list.map(x => x.id === merged.id ? merged : x));
  }
  private pickupsOf(o: Order) { return Object.fromEntries((o.returns ?? []).map(r => [r.id, { partnerId: r.pickupPartnerId ?? '', manName: r.pickupManName ?? '', manPhone: r.pickupManPhone ?? '' }])); }
  initDelivery(o: Order) {
    this.deliveryDraft.set({
      partnerId: o.deliveryPartnerId ?? '', manName: o.deliveryManName ?? '', manPhone: o.deliveryManPhone ?? '',
      tracking: o.trackingNumber ?? '', expected: toLocalInput(o.expectedDeliveryAt), deliveredTo: o.deliveredTo ?? ''
    });
    this.pickupDrafts.set(this.pickupsOf(o));
  }
  patchDelivery(change: Partial<DeliveryDraft>) { this.deliveryDraft.update(d => ({ ...d, ...change })); }
  /** True when the order's partner is inactive/deleted so it isn't in the picker list. */
  partnerMissing(o: Order) { return !!o.deliveryPartnerId && !this.partners().some(p => p.id === o.deliveryPartnerId); }
  patchPickup(id: string, change: Partial<PickupDraft>) {
    this.pickupDrafts.update(m => {
      const cur = m[id] ?? { partnerId: '', manName: '', manPhone: '' };
      const next = { ...m }; next[id] = { ...cur, ...change }; return next;
    });
  }

  saveDelivery() {
    const o = this.open(); if (!o || this.savingDelivery()) return;
    const d = this.deliveryDraft();
    this.savingDelivery.set(true);
    this.svc.updateDelivery(o.id, {
      deliveryPartnerId: d.partnerId || null, deliveryManName: d.manName.trim() || null, deliveryManPhone: d.manPhone.trim() || null,
      trackingNumber: d.tracking.trim() || null, expectedDeliveryAt: d.expected ? new Date(d.expected).toISOString() : null,
      deliveredTo: d.deliveredTo.trim() // empty clears it
    }).subscribe({
      next: updated => {
        this.savingDelivery.set(false);
        if (this.open()?.id === o.id) { this.initDelivery(this.open()!); this.apply(updated); } else this.load();
        this.toast.success('Delivery assignment saved.');
      },
      error: err => { this.savingDelivery.set(false); this.toast.error(err, 'Delivery assignment could not be saved.'); }
    });
  }

  async actReturn(r: ReturnRequest, status: number) {
    const o = this.open(); if (!o || this.returnBusy()) return;
    if (status === 2 && !await this.confirm.ask({ title: 'Reject this return?', message: 'The customer keeps the items and no refund is due.', confirmLabel: 'Reject return', danger: true })) return;
    if (status === 4 && !await this.confirm.ask({ title: 'Complete this return?', message: `The returned items go back into stock and the refund is calculated from the order prices.`, confirmLabel: 'Complete return', danger: true })) return;
    const draft = this.pickupDrafts()[r.id];
    this.returnBusy.set(r.id);
    this.svc.updateReturn(r.id, {
      status,
      ...(status === 3 || status === 1 ? { pickupPartnerId: draft?.partnerId || null, pickupManName: draft?.manName || null, pickupManPhone: draft?.manPhone || null } : {})
    }).subscribe({
      next: updated => {
        this.returnBusy.set(null);
        this.open.update(cur => cur ? { ...cur, returns: (cur.returns ?? []).map(x => x.id === updated.id ? updated : x) } : cur);
        this.refetch(); // what has been refunded in total changed too
        const refund = moneyText(updated.refundAmount ?? 0, this.store.currency(), this.locale);
        this.toast.success(status !== 4 ? 'Return updated.' : updated.refundAmount ? `Return completed. Refund ${refund}.` : 'Return completed. This order was already refunded.');
      },
      error: err => { this.returnBusy.set(null); this.toast.error(err, 'The return could not be updated.'); }
    });
  }

  async close() {
    if ((this.dirty() || this.deliveryDirty()) && !await this.confirm.ask({ title: 'Discard changes?', message: 'You have unsaved changes to this order.', confirmLabel: 'Discard', danger: true })) return;
    this.open.set(null);
  }

  /** One-click advance along the normal flow, e.g. Pending → Confirmed. */
  nextStep = computed(() => {
    const o = this.open(); if (!o || o.payBy) return null;
    const i = FLOW.indexOf(o.status);
    return i >= 0 && i < FLOW.length - 1 ? orderStatus(FLOW[i + 1]) : null;
  });
  advance() { const n = this.nextStep(); if (n) { this.draftStatus.set(n.value); this.save(); } }

  async save() {
    const o = this.open(); if (!o) return;
    const status = this.draftStatus();
    if (!this.auth.isAdmin && (status === 6 || this.draftPayment() === 3)) { this.toast.show('Only an administrator can process refunds.', 'error'); return; }
    if ((status === 5 || status === 6) && o.status !== status) {
      const ok = await this.confirm.ask({
        title: status === 5 ? 'Cancel this order?' : 'Mark as refunded?',
        message: `The ${o.items.reduce((a, i) => a + i.quantity, 0)} item(s) go back into stock. A cancelled or refunded order can’t be reopened.`,
        confirmLabel: status === 5 ? 'Cancel order' : 'Mark refunded', danger: true
      });
      if (!ok) return;
    }
    this.saving.set(true);
    // An online payment follows the gateway, so it's never sent from here.
    this.svc.updateStatus(o.id, o.paymentMethod === 7 ? { status } : { status, paymentStatus: this.draftPayment() }).subscribe({
      next: updated => {
        this.saving.set(false);
        if (this.open()?.id === o.id) { this.draftStatus.set(this.open()!.status); this.draftPayment.set(this.open()!.paymentStatus); this.apply(updated); } else this.load(); this.loadCounts(); this.events.ordersChanged.next();
        this.toast.success(`${o.orderNumber} is now ${orderStatus(updated.status).label.toLowerCase()}.`);
      },
      error: err => { this.saving.set(false); this.toast.error(err, 'The order could not be updated.'); }
    });
  }

  itemCount(o: Order) { return o.items?.reduce((a, i) => a + i.quantity, 0) ?? 0; }
  exporting = signal(false);
  /** Exports what the list shows: the chosen status and search, on all pages. */
  exportCsv() {
    this.exporting.set(true);
    this.svc.exportCsv(this.status(), this.search()).subscribe({
      next: file => { this.exporting.set(false); saveFile(file, `orders-${today()}.csv`); },
      error: () => { this.exporting.set(false); this.toast.show('The orders could not be exported.', 'error'); }
    });
  }
  copy(text: string) { navigator.clipboard?.writeText(text).then(() => this.toast.success('Copied to clipboard.')); }
}
