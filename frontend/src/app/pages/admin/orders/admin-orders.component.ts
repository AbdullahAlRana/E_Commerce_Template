import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { OrderService } from '../../../core/services/order.service';
import { Order } from '../../../core/models';
import { IconComponent } from '../ui/icon.component';
import { DrawerComponent } from '../ui/drawer.component';
import { PaginationComponent } from '../ui/pagination.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES, debounce, initials, orderStatus, paymentStatus } from '../ui/labels';
import { StudioEvents } from '../studio-events';

/** Normal fulfilment path shown as a timeline in the order panel. */
const FLOW = [0, 1, 2, 3, 4];

@Component({
  selector: 'app-admin-orders',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule, IconComponent, DrawerComponent, PaginationComponent],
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

  readonly statuses = ORDER_STATUSES;
  readonly payments = PAYMENT_STATUSES;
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

  ngOnInit() {
    const q = this.route.snapshot.queryParamMap;
    if (q.get('status') !== null) this.status.set(+q.get('status')!);
    this.load(); this.loadCounts();
    const id = q.get('open');
    if (id) this.svc.get(id).subscribe({ next: o => this.show(o), error: () => this.toast.show('That order could not be found.', 'error') });
    if (q.keys.length) this.router.navigate([], { queryParams: {}, replaceUrl: true });
  }

  load() {
    this.loading.set(true);
    this.svc.all(this.page(), this.pageSize(), this.status(), this.search()).subscribe({
      next: r => { this.items.set(r.items); this.total.set(r.totalCount); this.loading.set(false); },
      error: err => { this.loading.set(false); this.toast.error(err, 'Orders could not be loaded.'); }
    });
  }
  loadCounts() { this.svc.statusCounts().subscribe({ next: c => this.counts.set(c), error: () => undefined }); }
  setTab(v: number | null) { this.status.set(v); this.page.set(1); this.load(); }
  onSearch(v: string) { this.search.set(v); this.searchLater(); }
  goTo(p: number) { this.page.set(p); this.load(); }
  setPageSize(s: number) { this.pageSize.set(s); this.page.set(1); this.load(); }

  show(o: Order) {
    this.open.set(o); this.draftStatus.set(o.status); this.draftPayment.set(o.paymentStatus);
    // List rows already carry the customer; refresh to get the full record.
    this.svc.get(o.id).subscribe({ next: full => { if (this.open()?.id === o.id) this.open.set({ ...o, ...full, customerName: full.customerName ?? o.customerName, customerEmail: full.customerEmail ?? o.customerEmail }); }, error: () => undefined });
  }
  async close() {
    if (this.dirty() && !await this.confirm.ask({ title: 'Discard changes?', message: 'The new status hasn’t been saved.', confirmLabel: 'Discard', danger: true })) return;
    this.open.set(null);
  }

  /** One-click advance along the normal flow, e.g. Pending → Confirmed. */
  nextStep = computed(() => {
    const o = this.open(); if (!o) return null;
    const i = FLOW.indexOf(o.status);
    return i >= 0 && i < FLOW.length - 1 ? orderStatus(FLOW[i + 1]) : null;
  });
  advance() { const n = this.nextStep(); if (n) { this.draftStatus.set(n.value); this.save(); } }

  async save() {
    const o = this.open(); if (!o) return;
    const status = this.draftStatus();
    if ((status === 5 || status === 6) && o.status !== status) {
      const ok = await this.confirm.ask({
        title: status === 5 ? 'Cancel this order?' : 'Mark as refunded?',
        message: `The ${o.items.reduce((a, i) => a + i.quantity, 0)} item(s) go back into stock. A cancelled or refunded order can’t be reopened.`,
        confirmLabel: status === 5 ? 'Cancel order' : 'Mark refunded', danger: true
      });
      if (!ok) return;
    }
    this.saving.set(true);
    this.svc.updateStatus(o.id, { status, paymentStatus: this.draftPayment() }).subscribe({
      next: updated => {
        const merged = { ...o, ...updated, customerName: o.customerName, customerEmail: o.customerEmail };
        this.open.set(merged); this.draftStatus.set(merged.status); this.draftPayment.set(merged.paymentStatus);
        this.items.update(list => list.map(x => x.id === o.id ? merged : x));
        this.saving.set(false); this.loadCounts(); this.events.ordersChanged.next();
        this.toast.success(`${o.orderNumber} is now ${orderStatus(merged.status).label.toLowerCase()}.`);
      },
      error: err => { this.saving.set(false); this.toast.error(err, 'The order could not be updated.'); }
    });
  }

  itemCount(o: Order) { return o.items?.reduce((a, i) => a + i.quantity, 0) ?? 0; }
  copy(text: string) { navigator.clipboard?.writeText(text).then(() => this.toast.success('Copied to clipboard.')); }
}
