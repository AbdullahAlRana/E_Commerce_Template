import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, concat, of, toArray } from 'rxjs';
import { OrderService } from '../../core/services/order.service';
import { CartService } from '../../core/services/cart.service';
import { Order } from '../../core/models';
import { IconComponent } from '../admin/ui/icon.component';
import { ToastService } from '../admin/ui/feedback';
import { FormsModule } from '@angular/forms';
import { PAYMENT_METHODS, orderStatus, paymentStatus, returnStatus } from '../admin/ui/labels';
import { SeoService } from '../../shared/seo.service';

const FLOW = [0, 1, 2, 3, 7, 4];
/** Matches the API's return window (ReturnService.ReturnWindowDays). */
const RETURN_DAYS = 30;

/** A customer's view of one order: progress, items, totals, delivery, and a printable receipt. */
@Component({
  selector: 'app-account-order-detail',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule, RouterLink, IconComponent],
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
          @if (hasDelivery()) {
            <section class="card section-card">
              <h2>Delivery</h2>
              <dl class="totals" style="margin-top:var(--s-gap-list)">
                @if (o.deliveryPartnerName) { <div><dt>Partner</dt><dd>{{ o.deliveryPartnerName }}</dd></div> }
                @if (o.deliveryManName) { <div><dt>Delivery person</dt><dd>{{ o.deliveryManName }}</dd></div> }
                @if (o.deliveryManPhone) { <div><dt>Phone</dt><dd><a class="link" [href]="'tel:' + o.deliveryManPhone">{{ o.deliveryManPhone }}</a></dd></div> }
                @if (o.trackingNumber) { <div><dt>Tracking</dt><dd class="mono">{{ o.trackingNumber }}</dd></div> }
                @if (o.expectedDeliveryAt) { <div><dt>Expected</dt><dd>{{ o.expectedDeliveryAt | date:'EEE, MMM d · h:mm a' }}</dd></div> }
                @if (o.deliveredAt) { <div><dt>Delivered</dt><dd>{{ o.deliveredAt | date:'MMM d, y · h:mm a' }}@if (o.deliveredTo) { · {{ o.deliveredTo }} }</dd></div> }
              </dl>
              @if (o.trackingUrl) { <p style="margin-top:var(--s-gap-list)"><a class="btn btn-sm btn-ghost" [href]="o.trackingUrl" target="_blank" rel="noopener">Track parcel</a></p> }
            </section>
          }
          @if (o.notes) { <section class="card section-card"><h2>Your note</h2><p class="note" style="margin-top:var(--s-gap-list)">{{ o.notes }}</p></section> }
          <section class="card section-card no-print">
            <h2>Need help?</h2>
            <p class="section-lead">Questions about delivery, returns or this receipt? Reply to your order email and quote {{ o.orderNumber }}.</p>
            <a routerLink="/account/orders" class="link"><s-icon name="chevronLeft" [size]="14" />All orders</a>
          </section>
        </div>
      </div>

      <section class="card section-card no-print" style="margin-top:var(--s-gap)">
        <div class="order-head">
          <h2 style="margin:0">Returns</h2>
          @if (canReturn() && !showReturnForm()) { <button type="button" class="btn btn-sm btn-primary" (click)="openReturnForm()">Return items</button> }
        </div>
        @for (r of o.returns ?? []; track r.id) {
          <div style="padding-top:12px;margin-top:12px;border-top:1px dashed var(--s-border)">
            <div class="order-head">
              <span class="badge badge-dot" [class]="'badge badge-dot badge-' + returnStatus(r.status).tone">{{ returnStatus(r.status).label }}</span>
              <span class="muted">{{ r.createdAt | date:'MMM d, y' }}</span>
              @if (r.refundAmount != null) { <span class="muted">Refund {{ r.refundAmount | currency }}</span> }
              @if (r.status === 0 || r.status === 1) { <button type="button" class="btn btn-sm btn-ghost" (click)="cancelReturn(r)" [disabled]="cancellingReturn() === r.id">Cancel return</button> }
            </div>
            <ul class="line-items" style="margin-top:var(--s-gap-list)">
              @for (i of r.items; track i.id) { <li><span class="line-main"><strong>{{ i.productName }}</strong><span class="sub">Quantity {{ i.quantity }}</span></span><strong>{{ i.unitPrice * i.quantity | currency }}</strong></li> }
            </ul>
            <p class="note">{{ r.reason }}</p>
            @if (r.pickupManName || r.pickupManPhone || r.pickupPartnerName) {
              <p class="sub">Pickup by {{ r.pickupPartnerName || 'our partner' }}@if (r.pickupManName) { · {{ r.pickupManName }} }@if (r.pickupManPhone) { · {{ r.pickupManPhone }} }</p>
            }
          </div>
        } @empty {
          <p class="section-lead" style="margin-top:var(--s-gap-panel)">Changed your mind? Delivered items can be returned within {{ 30 }} days — unused and in their original packaging.</p>
        }
        @if (showReturnForm()) {
          <form (ngSubmit)="submitReturn(o)" style="margin-top:var(--s-gap);display:grid;gap:var(--s-gap)">
            <ul class="line-items">
              @for (i of o.items; track i.id) {
                @if (availableQty(i.id) > 0) {
                  <li>
                    <span class="thumb">@if (i.productImage) { <img [src]="i.productImage" [alt]="i.productName" /> } @else { <s-icon name="image" /> }</span>
                    <span class="line-main"><strong>{{ i.productName }}</strong><span class="sub">{{ i.unitPrice | currency }} each · {{ availableQty(i.id) }} returnable</span></span>
                    <label class="sub">Qty <input class="input" type="number" min="0" [max]="availableQty(i.id)" style="width:72px" [value]="returnQtys()[i.id] ?? 0" (input)="setReturnQty(i.id, +$any($event.target).value || 0)" [attr.aria-label]="'Return quantity of ' + i.productName" /></label>
                  </li>
                }
              }
            </ul>
            <div class="field">
              <label for="return-reason">Reason for return</label>
              <textarea id="return-reason" class="input" rows="3" name="reason" [ngModel]="returnReason()" (ngModelChange)="returnReason.set($event)" placeholder="e.g. Wrong size, arrived damaged…"></textarea>
            </div>
            <p class="sub">Our delivery partner will collect the items. Once they’re back, the refund goes to your original payment method.</p>
            <div class="page-actions">
              <button type="button" class="btn btn-ghost" (click)="showReturnForm.set(false)">Cancel</button>
              <button type="submit" class="btn btn-primary" [disabled]="submittingReturn()">@if (submittingReturn()) { <span class="spinner"></span> }Submit return</button>
            </div>
          </form>
        }
      </section>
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
  hint = computed(() => ({
    0: 'We’ve received your order and will confirm it shortly.',
    1: 'Confirmed — we’re getting it ready.',
    2: 'Being packed now.',
    3: 'On its way to you.',
    7: 'Out for delivery — it should reach you today.',
    4: 'Delivered. Enjoy!'
  } as Record<number, string>)[this.order()?.status ?? 0] ?? '');

  returnStatus = returnStatus;
  showReturnForm = signal(false);
  returnReason = signal('');
  returnQtys = signal<Record<string, number>>({});
  submittingReturn = signal(false);
  cancellingReturn = signal<string | null>(null);

  /** Quantity of a line that can still be returned (not already committed to a return). */
  availableQty(itemId: string) {
    const o = this.order(); if (!o) return 0;
    const item = o.items.find(i => i.id === itemId);
    if (!item) return 0;
    const committed = (o.returns ?? []).filter(r => [0, 1, 3, 4].includes(r.status))
      .flatMap(r => r.items).filter(i => i.orderItemId === itemId).reduce((a, i) => a + i.quantity, 0);
    return Math.max(0, item.quantity - committed);
  }
  canReturn = computed(() => {
    const o = this.order(); if (!o || o.status !== 4) return false;
    const delivered = new Date(o.deliveredAt ?? o.createdAt).getTime();
    if (Date.now() > delivered + RETURN_DAYS * 864e5) return false;
    return o.items.some(i => this.availableQty(i.id) > 0);
  });
  hasDelivery = computed(() => {
    const o = this.order();
    return !!o && !!(o.deliveryPartnerName || o.deliveryManName || o.deliveryManPhone || o.trackingNumber || o.expectedDeliveryAt);
  });

  openReturnForm() {
    const o = this.order(); if (!o) return;
    const qtys: Record<string, number> = {};
    for (const i of o.items) qtys[i.id] = this.availableQty(i.id);
    this.returnQtys.set(qtys); this.returnReason.set(''); this.showReturnForm.set(true);
  }
  submitReturn(o: Order) {
    const items = o.items.map(i => ({ orderItemId: i.id, quantity: Math.floor(this.returnQtys()[i.id] ?? 0) })).filter(x => x.quantity > 0);
    if (!items.length) { this.toast.show('Choose at least one item and quantity to return.', 'error'); return; }
    if (!this.returnReason().trim()) { this.toast.show('Tell us why you’re returning these items.', 'error'); return; }
    this.submittingReturn.set(true);
    this.api.createReturn(o.id, { reason: this.returnReason().trim(), items }).subscribe({
      next: () => {
        this.submittingReturn.set(false); this.showReturnForm.set(false);
        this.toast.success('Return requested. We’ll email you once it’s reviewed.');
        this.api.get(o.id).subscribe({ next: fresh => this.order.set(fresh) });
      },
      error: err => { this.submittingReturn.set(false); this.toast.error(err, 'Your return could not be submitted.'); }
    });
  }
  cancelReturn(r: { id: string }) {
    this.cancellingReturn.set(r.id);
    this.api.cancelReturn(r.id).subscribe({
      next: () => { this.cancellingReturn.set(null); this.toast.success('Return cancelled.'); this.reload(); },
      error: err => { this.cancellingReturn.set(null); this.toast.error(err, 'This return could not be cancelled.'); }
    });
  }
  private reload() { const o = this.order(); if (o) this.api.get(o.id).subscribe({ next: fresh => this.order.set(fresh) }); }
  setReturnQty(itemId: string, v: number) { this.returnQtys.update(m => { const next = { ...m }; next[itemId] = v; return next; }); }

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
