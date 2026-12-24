import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LiveService } from '../../core/services/live.service';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, concat, of, toArray } from 'rxjs';
import { OrderService } from '../../core/services/order.service';
import { CartService } from '../../core/services/cart.service';
import { Order } from '../../core/models';
import { IconComponent } from '../admin/ui/icon.component';
import { ToastService } from '../admin/ui/feedback';
import { orderStatus } from '../admin/ui/labels';

type Filter = 'all' | 'open' | 'delivered' | 'closed';
const OPEN = [0, 1, 2, 3, 7];

@Component({
  selector: 'app-account-orders',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="acct-head"><div><h1>Orders</h1><p>Track deliveries, view receipts and buy favourites again.</p></div></header>

    <div class="toolbar toolbar-bare">
      <div class="segmented" role="group" aria-label="Filter orders">
        @for (f of filters; track f.key) {
          <button type="button" [class.active]="filter() === f.key" (click)="filter.set(f.key)">{{ f.label }}<span class="muted">{{ countFor(f.key) }}</span></button>
        }
      </div>
      <label class="search-field"><s-icon name="search" [size]="16" />
        <input type="search" placeholder="Search by order number or product" [ngModel]="search()" (ngModelChange)="search.set($event)" aria-label="Search orders" /></label>
    </div>

    @if (loading() && !orders().length) {
      <div class="list">@for (i of [1,2,3]; track i) { <div class="skeleton" style="height:96px"></div> }</div>
    } @else if (failed() && !orders().length) {
      <div class="card empty" role="alert"><div class="empty-icon"><s-icon name="alert" [size]="22" /></div><h3>Your orders couldn’t be loaded</h3><p>Check your connection, then try again.</p><button type="button" class="btn btn-primary" (click)="load()">Try again</button></div>
    } @else {
      <div class="list">
      @for (o of visible(); track o.id) {
        <article class="order-card">
          <div>
            <div class="order-card-top">
              <a class="mono link" [routerLink]="['/account/orders', o.id]" style="font-size:14px">{{ o.orderNumber }}</a>
              <span class="badge badge-dot" [class]="'badge badge-dot badge-' + status(o.status).tone">{{ status(o.status).label }}</span>
              <span class="sub" style="display:inline">Placed {{ o.createdAt | date:'MMM d, y' }}</span>
            </div>
            <div class="order-thumbs">
              @for (i of o.items.slice(0, 4); track i.id) {
                <span class="thumb" [title]="i.productName">@if (i.productImage) { <img [src]="i.productImage" [alt]="i.productName" /> } @else { <s-icon name="image" [size]="15" /> }</span>
              }
              @if (o.items.length > 4) { <span class="more">+{{ o.items.length - 4 }}</span> }
            </div>
            <span class="sub">{{ names(o) }}</span>
          </div>
          <div class="order-card-side">
            <strong>{{ o.total | currency }}</strong>
            <div class="page-actions">
              @if (o.status === 4 || o.status === 5 || o.status === 6) {
                <button type="button" class="btn btn-sm btn-ghost" (click)="buyAgain(o)" [disabled]="busy() === o.id"><s-icon name="refresh" [size]="14" />Buy again</button>
              }
              <a class="btn btn-sm btn-primary" [routerLink]="['/account/orders', o.id]">{{ isOpen(o) ? 'Track order' : 'View order' }}</a>
            </div>
          </div>
        </article>
      } @empty {
        <div class="card empty">
          <div class="empty-icon"><s-icon name="receipt" [size]="22" /></div>
          @if (orders().length) { <h3>No orders match</h3><p>Try another filter or search.</p> }
          @else { <h3>No orders yet</h3><p>When you check out, your orders and their status appear here.</p><a routerLink="/products" class="btn btn-primary">Browse the collection</a> }
        </div>
      }
      </div>
      @if (hasMore()) { <button type="button" class="btn btn-ghost" style="align-self:center" (click)="loadMore()" [disabled]="loading()">Show older orders</button> }
    }
  `
})
export class AccountOrdersComponent implements OnInit {
  private api = inject(OrderService);
  private cart = inject(CartService);
  private toast = inject(ToastService);
  private router = inject(Router);
  orders = signal<Order[]>([]);
  total = signal(0);
  page = signal(1);
  loading = signal(true);
  failed = signal(false);
  busy = signal<string | null>(null);
  filter = signal<Filter>('all');
  search = signal('');
  status = orderStatus;
  readonly filters: { key: Filter; label: string }[] = [{ key: 'all', label: 'All' }, { key: 'open', label: 'In progress' }, { key: 'delivered', label: 'Delivered' }, { key: 'closed', label: 'Cancelled' }];
  hasMore = computed(() => this.orders().length < this.total());
  visible = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.orders().filter(o => this.matches(o, this.filter()) && (!q || o.orderNumber.toLowerCase().includes(q) || o.items.some(i => i.productName.toLowerCase().includes(q))));
  });

  constructor() {
    // An order moved on: update it in place, or add it when it is new.
    inject(LiveService).order$.pipe(takeUntilDestroyed()).subscribe(e => this.api.get(e.id).subscribe({ next: o => this.orders.update(l => l.some(x => x.id === o.id) ? l.map(x => x.id === o.id ? o : x) : [o, ...l]), error: () => undefined }));
  }
  ngOnInit() { this.load(); }
  load(page = 1) {
    this.loading.set(true); this.failed.set(false);
    this.api.myOrders(page, 20).subscribe({
      next: r => { this.page.set(page); this.orders.update(list => [...list, ...r.items.filter(o => !list.some(x => x.id === o.id))]); this.total.set(r.totalCount); this.loading.set(false); },
      error: err => { this.loading.set(false); this.failed.set(true); if (page > 1) this.toast.error(err, 'Your older orders could not be loaded.'); }
    });
  }
  loadMore() { this.load(this.page() + 1); }
  isOpen(o: Order) { return OPEN.includes(o.status); }
  countFor(f: Filter) { return this.orders().filter(o => this.matches(o, f)).length; }
  private matches(o: Order, f: Filter) { return f === 'all' || (f === 'open' && this.isOpen(o)) || (f === 'delivered' && o.status === 4) || (f === 'closed' && (o.status === 5 || o.status === 6)); }
  names(o: Order) { const n = o.items.map(i => i.productName); return n.slice(0, 3).join(', ') + (n.length > 3 ? ` and ${n.length - 3} more` : ''); }

  /** Adds each item back to the bag; anything no longer available is skipped. */
  buyAgain(o: Order) {
    this.busy.set(o.id);
    concat(...o.items.map(i => this.cart.add(i.productId, i.quantity, i.variantId).pipe(catchError(() => of(null))))).pipe(toArray()).subscribe(results => {
      this.busy.set(null);
      const added = results.filter(Boolean).length;
      if (!added) this.toast.show('Those items aren’t available right now.', 'error');
      else this.toast.success(added === o.items.length ? 'Added everything to your bag.' : `Added ${added} of ${o.items.length} items. The rest are unavailable.`, { label: 'View bag', run: () => void this.router.navigateByUrl('/cart') });
    });
  }
}
