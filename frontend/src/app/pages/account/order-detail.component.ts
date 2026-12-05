import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, concat, of, toArray } from 'rxjs';
import { OrderService } from '../../core/services/order.service';
import { CartService } from '../../core/services/cart.service';
import { Order } from '../../core/models';
import { IconComponent } from '../admin/ui/icon.component';
import { ToastService } from '../admin/ui/feedback';
import { PAYMENT_METHODS, orderStatus, paymentStatus } from '../admin/ui/labels';
import { SeoService } from '../../shared/seo.service';

const FLOW = [0, 1, 2, 3, 4];

/** A customer's view of one order: progress, items, totals, delivery, and a printable receipt. */
@Component({
  selector: 'app-account-order-detail',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (order(); as o) {
      <header class="acct-head">
        <div><h1 class="mono">{{ o.orderNumber }}</h1><p>Placed {{ o.createdAt | date:'EEEE, MMM d, y · h:mm a' }}</p></div>
        <div class="page-actions no-print">
          <button type="button" class="btn btn-ghost" (click)="print()"><s-icon name="receipt" [size]="15" />Print receipt</button>
          @if (closed()) { <button type="button" class="btn btn-primary" (click)="buyAgain(o)" [disabled]="buying()"><s-icon name="refresh" [size]="15" />Buy again</button> }
        </div>
      </header>

      <section class="card section-card">
        <div class="order-head">
          <span class="badge badge-dot" [class]="'badge badge-dot badge-' + status(o.status).tone">{{ status(o.status).label }}</span>
          <span class="badge" [class]="'badge badge-' + payment(o.paymentStatus).tone">{{ payment(o.paymentStatus).label }}</span>
          <span class="muted">{{ methods[o.paymentMethod] }}</span>
        </div>
        @if (o.status === 5 || o.status === 6) {
          <div class="notice notice-danger" style="margin-top:var(--s-gap-panel)"><s-icon name="ban" [size]="17" />This order was {{ status(o.status).label.toLowerCase() }}. Any payment is returned to your original payment method.</div>
        } @else {
          <ol class="timeline" style="margin-top:var(--s-gap)">
            @for (step of timeline(); track step.value) {
              <li [class.done]="step.done" [class.current]="step.current"><span class="timeline-dot">@if (step.done) { <s-icon name="check" [size]="12" [stroke]="2.6" /> }</span>{{ step.label }}</li>
            }
          </ol>
          <p class="sub" style="margin-top:var(--s-gap-panel);text-align:center">{{ hint() }}</p>
        }
      </section>

      <div class="grid-2-1">
        <section class="card section-card">
          <h2>Items <span class="muted">· {{ count(o) }}</span></h2>
          <ul class="line-items" style="margin-top:var(--s-gap-list)">
            @for (i of o.items; track i.id) {
              <li>
                <a class="thumb" [routerLink]="i.productSlug ? ['/products', i.productSlug] : null">@if (i.productImage) { <img [src]="i.productImage" [alt]="i.productName" /> } @else { <s-icon name="image" /> }</a>
                <span class="line-main"><a [routerLink]="i.productSlug ? ['/products', i.productSlug] : null"><strong>{{ i.productName }}</strong></a><span class="sub">{{ i.unitPrice | currency }} × {{ i.quantity }}</span></span>
                <strong>{{ i.total | currency }}</strong>
              </li>
            }
          </ul>
          <dl class="totals">
            <div><dt>Subtotal</dt><dd>{{ o.subTotal | currency }}</dd></div>
            @if (o.discount) { <div><dt>Discount @if (o.couponCode) { <span class="badge badge-brand mono">{{ o.couponCode }}</span> }</dt><dd class="success">−{{ o.discount | currency }}</dd></div> }
            <div><dt>Delivery</dt><dd>{{ o.shippingCost ? (o.shippingCost | currency) : 'Free' }}</dd></div>
            <div><dt>Tax</dt><dd>{{ o.tax | currency }}</dd></div>
            <div class="grand"><dt>Total</dt><dd>{{ o.total | currency }}</dd></div>
          </dl>
        </section>
        <div class="stack">
          <section class="card section-card">
            <h2>Delivery address</h2>
            @if (o.shippingAddress; as a) {
              <address class="address" style="margin-top:var(--s-gap-list)"><strong>{{ a.fullName }}</strong><br />{{ a.street }}<br />{{ a.city }}, {{ a.state }} {{ a.zipCode }}<br />{{ a.country }}<br /><span class="sub">{{ a.phone }}</span></address>
            } @else { <p class="muted" style="margin-top:var(--s-gap-list)">No address on this order.</p> }
          </section>
          @if (o.notes) { <section class="card section-card"><h2>Your note</h2><p class="note" style="margin-top:var(--s-gap-list)">{{ o.notes }}</p></section> }
          <section class="card section-card no-print">
            <h2>Need help?</h2>
            <p class="section-lead">Questions about delivery, returns or this receipt? Reply to your order email and quote {{ o.orderNumber }}.</p>
            <a routerLink="/account/orders" class="link"><s-icon name="chevronLeft" [size]="14" />All orders</a>
          </section>
        </div>
      </div>
    } @else if (failed()) {
      <div class="card empty"><div class="empty-icon danger"><s-icon name="alert" [size]="22" /></div><h3>We couldn’t find that order</h3><p>It may belong to a different account.</p><a routerLink="/account/orders" class="btn btn-primary">Back to your orders</a></div>
    } @else {
      <div class="card"><div class="skeleton sk-line w40"></div><div class="skeleton sk-chart" style="margin-top:var(--s-gap-list)"></div></div>
    }
  `
})
export class AccountOrderDetailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private api = inject(OrderService);
  private cart = inject(CartService);
  private toast = inject(ToastService);
  private seo = inject(SeoService);
  order = signal<Order | null>(null);
  failed = signal(false);
  buying = signal(false);
  status = orderStatus; payment = paymentStatus;
  readonly methods = PAYMENT_METHODS;
  closed = computed(() => { const s = this.order()?.status; return s === 4 || s === 5 || s === 6; });
  timeline = computed(() => {
    const o = this.order(); if (!o) return [];
    const reached = FLOW.indexOf(o.status);
    return FLOW.map((s, i) => ({ ...orderStatus(s), done: i <= reached, current: i === reached }));
  });
  hint = computed(() => ['We’ve received your order and will confirm it shortly.', 'Confirmed — we’re getting it ready.', 'Being packed now.', 'On its way to you.', 'Delivered. Enjoy!'][this.order()?.status ?? 0] ?? '');

  ngOnInit() {
    this.route.paramMap.subscribe(p => {
      this.order.set(null); this.failed.set(false);
      this.api.get(p.get('id')!).subscribe({
        next: o => { this.order.set(o); this.seo.set({ title: `Order ${o.orderNumber}` }); },
        error: () => this.failed.set(true)
      });
    });
  }
  count(o: Order) { return o.items.reduce((a, i) => a + i.quantity, 0); }
  print() { window.print(); }
  buyAgain(o: Order) {
    this.buying.set(true);
    concat(...o.items.map(i => this.cart.add(i.productId, i.quantity).pipe(catchError(() => of(null))))).pipe(toArray()).subscribe(results => {
      this.buying.set(false);
      const added = results.filter(Boolean).length;
      if (!added) this.toast.show('Those items aren’t available right now.', 'error');
      else this.toast.success(added === o.items.length ? 'Added everything to your bag.' : `Added ${added} of ${o.items.length} items. The rest are unavailable.`, { label: 'View bag', run: () => location.assign('/cart') });
    });
  }
}
