import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { OrderService, OrderTracking } from '../../core/services/order.service';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { SeoService } from '../../shared/seo.service';

const STEPS = [{ value: 0, label: 'Received' }, { value: 1, label: 'Confirmed' }, { value: 2, label: 'Being packed' }, { value: 3, label: 'Shipped' }, { value: 7, label: 'Out for delivery' }, { value: 4, label: 'Delivered' }];

/** Order progress without signing in: the order number and the email it was placed with. */
@Component({
  selector: 'app-track-order',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterLink, BreadcrumbsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-breadcrumbs [items]="[{ label: 'Help', link: '/help/faq' }, { label: 'Track an order' }]" />
    <div class="page">
      <section>
        <h1>Track your order</h1>
        <p class="lead">Both details are in your confirmation email.</p>
        <form (ngSubmit)="find()" novalidate>
          <label for="t-number">Order number</label>
          <input id="t-number" name="number" [ngModel]="number()" (ngModelChange)="number.set($event)" placeholder="ORD-20261222-A1B2C3" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="60" />
          <label for="t-email">Email</label>
          <input id="t-email" name="email" type="email" [ngModel]="email()" (ngModelChange)="email.set($event)" placeholder="name@example.com" autocomplete="email" maxlength="256" />
          <button type="submit" [disabled]="loading()">{{ loading() ? 'Looking…' : 'Track order' }}</button>
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        </form>
        @if (auth.user()) { <p class="alt">You’re signed in, so <a routerLink="/account/orders">all your orders</a> are in your account.</p> }
      </section>

      @if (order(); as o) {
        <section class="result" aria-live="polite">
          <p class="num">{{ o.orderNumber }}</p>
          @if (o.status === 5 || o.status === 6) { <h2>This order was {{ o.status === 5 ? 'cancelled' : 'refunded' }}.</h2> }
          @else {
            <h2>{{ headline() }}</h2>
            @if (o.expectedDeliveryAt && o.status !== 4) { <p class="lead">Expected {{ o.expectedDeliveryAt | date:'EEEE, MMMM d' }}</p> }
            <ol>@for (s of steps(); track s.value) { <li [class.done]="s.done" [attr.aria-current]="s.current ? 'step' : null"><i aria-hidden="true"></i><span>{{ s.label }}</span>@if (s.at) { <time>{{ s.at | date:'MMM d' }}</time> }</li> }</ol>
          }
          @if (o.deliveryPartnerName || o.trackingNumber) {
            <p class="courier">{{ o.deliveryPartnerName || 'Courier' }}@if (o.trackingNumber) { <span>{{ o.trackingNumber }}</span> }@if (o.trackingUrl) { <a [href]="o.trackingUrl" target="_blank" rel="noopener">Follow the parcel</a> }</p>
          }
          <ul>@for (i of o.items; track $index) { <li>@if (i.productImage) { <img [src]="i.productImage" alt="" (error)="$any($event.target).remove()" /> }<span>{{ i.productName }}</span><span>× {{ i.quantity }}</span></li> }</ul>
        </section>
      }
    </div>`,
  styles: [`
    .page { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 60px; align-items: start; padding: 12px 0 60px; }
    h1 { margin: 0; } h2 { margin: 6px 0 0; font-size: 26px; letter-spacing: -.02em; }
    .lead { margin: 10px 0 0; color: #4a524b; }
    form { max-width: 440px; margin-top: 26px; }
    label { display: block; margin: 16px 0 7px; font-size: 14px; font-weight: 650; }
    input { width: 100%; min-height: 50px; padding: 0 16px; border: 1px solid #c9d1c4; border-radius: 13px; background: #fff; color: var(--ink); font-size: 16px; }
    button { min-height: 52px; margin-top: 22px; padding: 0 30px; border: 0; border-radius: 99px; background: var(--brand-dark); color: #fff; font-weight: 650; }
    button:disabled { opacity: .6; }
    .error { margin: 16px 0 0; color: var(--danger); } .alt { margin-top: 22px; font-size: 14px; color: #4a524b; }
    a { color: var(--brand-dark); font-weight: 650; text-decoration: underline; text-underline-offset: 3px; }
    .result { padding: 30px; border-radius: 22px; background: #eef2ea; }
    .num { margin: 0; font-size: 14px; color: #4a524b; letter-spacing: .02em; }
    ol, ul { margin: 24px 0 0; padding: 0; list-style: none; }
    ol li { position: relative; display: flex; align-items: center; gap: 14px; min-height: 42px; color: #687064; }
    ol i { position: relative; z-index: 1; width: 14px; height: 14px; border: 2px solid #aab5a3; border-radius: 50%; background: #eef2ea; }
    ol li:not(:last-child)::after { content: ''; position: absolute; inset-inline-start: 6px; top: 50%; width: 2px; height: 100%; background: #cdd6c7; }
    .done { color: var(--ink); } .done i { border-color: var(--brand-dark); background: var(--brand-dark); }
    li[aria-current] { font-weight: 700; } time { margin-inline-start: auto; font-size: 14px; font-weight: 400; }
    .courier { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 22px 0 0; padding-top: 18px; border-top: 1px solid #d3dccd; } .courier span { font-family: ui-monospace, monospace; font-size: 14px; }
    ul { padding-top: 18px; border-top: 1px solid #d3dccd; } ul li { display: flex; align-items: center; gap: 14px; padding: 6px 0; } ul img { width: 46px; height: 46px; border-radius: 10px; object-fit: cover; } ul span:last-child { margin-inline-start: auto; }
    @media (max-width: 860px) { .page { grid-template-columns: minmax(0, 1fr); gap: 34px; } .result { padding: 22px; } }
  `]
})
export class TrackOrderComponent {
  private api = inject(OrderService);
  auth = inject(AuthService);
  number = signal('');
  email = signal(this.auth.user()?.email ?? '');
  loading = signal(false);
  error = signal('');
  order = signal<OrderTracking | null>(null);
  headline = computed(() => ({ 0: 'We’ve got your order', 1: 'Confirmed, and up next', 2: 'We’re packing it now', 3: 'It’s on its way', 7: 'Out for delivery today', 4: 'Delivered' } as Record<number, string>)[this.order()?.status ?? 0]);
  steps = computed(() => {
    const o = this.order(); if (!o) return [];
    const at: Record<number, string | undefined> = { 0: o.createdAt, 3: o.shippedAt, 7: o.outForDeliveryAt, 4: o.deliveredAt };
    const reached = STEPS.findIndex(s => s.value === o.status);
    return STEPS.map((s, i) => ({ ...s, done: i <= reached, current: i === reached, at: i <= reached ? at[s.value] : undefined }));
  });

  constructor() { inject(SeoService).set({ title: 'Track your order', description: 'See where your order is. Enter your order number and the email you ordered with, no sign-in needed.', path: '/track-order' }); }

  find() {
    if (!this.number().trim() || !this.email().trim()) { this.error.set('Enter your order number and email.'); return; }
    this.loading.set(true); this.error.set(''); this.order.set(null);
    this.api.track(this.number().trim(), this.email().trim()).subscribe({
      next: o => { this.loading.set(false); this.order.set(o); },
      error: e => { this.loading.set(false); this.error.set(e?.status === 429 ? 'Too many tries. Please wait a few minutes.' : e?.status === 400 ? 'Check that the email address is complete.' : e?.error?.message || 'We couldn’t look that up right now. Please try again.'); }
    });
  }
}
