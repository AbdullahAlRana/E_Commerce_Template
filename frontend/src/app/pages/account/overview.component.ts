import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { OrderService } from '../../core/services/order.service';
import { Order } from '../../core/models';
import { IconComponent } from '../admin/ui/icon.component';
import { orderStatus } from '../admin/ui/labels';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LiveService } from '../../core/services/live.service';
import { ToReviewComponent } from '../../shared/to-review.component';
import { AccountState } from './account-state';

@Component({
  selector: 'app-account-overview',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, RouterLink, IconComponent, ToReviewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="acct-head">
      <div><h1>{{ greeting }}@if (state.profile(); as p) {<span>, {{ p.firstName }}</span>}</h1><p>Your orders, saved items and account settings in one place.</p></div>
      <a routerLink="/products" class="btn btn-primary"><s-icon name="store" [size]="16" />Continue shopping</a>
    </header>

    @if (state.profile(); as p) {
      @if (!p.emailConfirmed) {
        <div class="notice notice-warning"><s-icon name="alert" [size]="17" />Your email isn’t verified yet, so password reset emails can’t reach you.
          <a routerLink="/account/profile" class="btn btn-sm btn-ghost">Verify now</a></div>
      }

      <div class="kpi-grid compact">
        <a class="card kpi" routerLink="/account/orders"><div class="kpi-top"><span class="kpi-label">Orders</span><span class="kpi-icon"><s-icon name="receipt" [size]="16" /></span></div>
          <div class="kpi-value">{{ p.stats.orders }}</div><span class="sub">{{ p.stats.openOrders ? p.stats.openOrders + ' on the way' : 'None in progress' }}</span></a>
        <div class="card kpi"><div class="kpi-top"><span class="kpi-label">Total spent</span><span class="kpi-icon"><s-icon name="dollar" [size]="16" /></span></div>
          <div class="kpi-value">{{ p.stats.totalSpent | currency:undefined:'symbol':'1.0-0' }}</div><span class="sub">@if (p.stats.lastOrderAt) { Last order {{ p.stats.lastOrderAt | date:'MMM d' }} } @else { No orders yet }</span></div>
        <a class="card kpi" routerLink="/account/wishlist"><div class="kpi-top"><span class="kpi-label">Wishlist</span><span class="kpi-icon"><s-icon name="star" [size]="16" /></span></div>
          <div class="kpi-value">{{ p.stats.wishlistItems }}</div><span class="sub">Saved for later</span></a>
        <a class="card kpi" routerLink="/account/addresses"><div class="kpi-top"><span class="kpi-label">Addresses</span><span class="kpi-icon"><s-icon name="truck" [size]="16" /></span></div>
          <div class="kpi-value">{{ p.stats.addresses }}</div><span class="sub">For faster checkout</span></a>
      </div>

      <app-to-review />

      <div class="grid-2-1">
        <section class="card section-card">
          <div class="card-head"><div><h2>Recent orders</h2></div><a routerLink="/account/orders" class="link">All orders <s-icon name="chevronRight" [size]="14" /></a></div>
          @if (loadingOrders()) { <div class="list"><div class="skeleton sk-row"></div><div class="skeleton sk-row"></div></div> }
          @else {
            <div class="list">
              @for (o of orders(); track o.id) {
                <a class="order-card" [routerLink]="['/account/orders', o.id]">
                  <div>
                    <div class="order-card-top"><strong class="mono">{{ o.orderNumber }}</strong>
                      <span class="badge badge-dot" [class]="'badge badge-dot badge-' + status(o.status).tone">{{ status(o.status).label }}</span></div>
                    <span class="sub">{{ o.createdAt | date:'MMM d, y' }} · {{ count(o) }} {{ count(o) === 1 ? 'item' : 'items' }}</span>
                  </div>
                  <div class="order-card-side"><strong>{{ o.total | currency }}</strong><span class="link">Details <s-icon name="chevronRight" [size]="14" /></span></div>
                </a>
              } @empty { @if (failed()) {
                <div class="empty slim" role="alert"><p>Your orders couldn’t be loaded.</p><button type="button" class="btn btn-ghost" (click)="loadOrders()">Try again</button></div>
              } @else {
                <div class="empty slim"><div class="empty-icon"><s-icon name="receipt" [size]="20" /></div><p>When you place an order, you can track it here.</p>
                  <a routerLink="/products" class="btn btn-ghost">Start shopping</a></div>
              } }
            </div>
          }
        </section>

        <section class="card section-card">
          <div class="card-head"><div><h2>Account setup</h2><p class="muted">{{ state.completion() }}% complete</p></div></div>
          <div class="progress" style="margin-bottom:var(--s-gap-list)"><i [style.width.%]="state.completion()"></i></div>
          <ul class="checklist">
            @for (t of state.todo(); track t.key) {
              <li [class.done]="t.done">
                <span class="tick"><s-icon name="check" [size]="13" [stroke]="2.6" /></span>
                <span class="check-text">{{ t.label }}</span>
                @if (!t.done) { <a [routerLink]="t.link" class="link">Do it <s-icon name="chevronRight" [size]="13" /></a> }
              </li>
            }
          </ul>
        </section>
      </div>

      @if (state.isAdmin()) {
        <section class="card section-card">
          <div class="card-head"><div><h2>You’re a store admin</h2><p class="muted">Manage the catalog, orders and customers in the Studio.</p></div>
            <a routerLink="/admin" class="btn btn-primary"><s-icon name="store" [size]="16" />Open Studio</a></div>
          <div class="quick-grid">
            <a class="quick" routerLink="/admin/orders" [queryParams]="{ status: 0 }"><span class="kpi-icon"><s-icon name="receipt" [size]="16" /></span><strong>Pending orders</strong><span>Confirm and fulfil</span></a>
            <a class="quick" routerLink="/admin/products" [queryParams]="{ new: 1 }"><span class="kpi-icon"><s-icon name="plus" [size]="16" /></span><strong>Add a product</strong><span>Grow the catalog</span></a>
            <a class="quick" routerLink="/admin/messages"><span class="kpi-icon"><s-icon name="chat" [size]="16" /></span><strong>Messages</strong><span>Answer shoppers</span></a>
          </div>
        </section>
      }
    } @else {
      <div class="kpi-grid compact">@for (i of [1,2,3,4]; track i) { <div class="card kpi"><div class="skeleton sk-line w40"></div><div class="skeleton sk-big"></div></div> }</div>
    }
  `
})
export class AccountOverviewComponent implements OnInit {
  state = inject(AccountState);
  private ordersApi = inject(OrderService);
  orders = signal<Order[]>([]);
  loadingOrders = signal(true);
  failed = signal(false);
  status = orderStatus;
  greeting = (() => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; })();

  constructor() { inject(LiveService).order$.pipe(takeUntilDestroyed()).subscribe(() => this.loadOrders()); }
  ngOnInit() { this.loadOrders(); }
  loadOrders() {
    this.failed.set(false);
    this.ordersApi.myOrders(1, 3).subscribe({ next: r => { this.orders.set(r.items); this.loadingOrders.set(false); }, error: () => { this.loadingOrders.set(false); this.failed.set(true); } });
  }
  count(o: Order) { return o.items.reduce((a, i) => a + i.quantity, 0); }
}
