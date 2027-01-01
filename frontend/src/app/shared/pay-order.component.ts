import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Order } from '../core/models';
import { PaymentService } from '../core/services/payment.service';
import { GuestOrderService } from '../core/services/guest-order.service';
import { IconComponent } from '../pages/admin/ui/icon.component';

/** On an order that waits for online payment: what happened, how long is left, and the button to pay. */
@Component({
  selector: 'app-pay-order', standalone: true, imports: [DatePipe, IconComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (order().payBy; as by) {
      <section class="card section-card pay" [class.over]="over()">
        <div class="text" role="status">
          @if (checking()) { <h2><span class="spinner dark"></span> Checking your payment…</h2><p>This usually takes a few seconds.</p> }
          @else if (over()) { <h2>The time to pay has passed</h2><p>This order will be cancelled shortly and you won’t be charged. You can order the items again.</p> }
          @else {
            <h2>{{ heading() }}</h2>
            <p>We’re holding your items until {{ by | date:'shortTime' }}. Nothing ships before the payment arrives.</p>
          }
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        </div>
        @if (!over() && !checking()) { <button type="button" class="btn btn-primary" (click)="pay()" [disabled]="busy()"><s-icon name="card" [size]="16" />{{ busy() ? 'Opening the payment page…' : 'Pay now' }}</button> }
      </section>
    } @else if (result() === 'success' && order().paymentStatus === 1) {
      <section class="card section-card pay done"><div class="text" role="status"><h2>Payment received. Thank you!</h2><p>We’ve emailed your confirmation and will tell you when it ships.</p></div></section>
    }
  `,
  styles: `
    :host { display: contents; }
    .pay { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; border-color: color-mix(in srgb, var(--s-warning) 45%, transparent); }
    .pay.done { border-color: color-mix(in srgb, var(--s-success) 45%, transparent); }
    .pay.over { border-color: var(--s-border); }
    .text { flex: 1 1 260px; } h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 4px; } p { margin: 0; color: var(--s-muted); } .error { margin-top: 8px; color: var(--s-danger); }
    .btn { min-height: 44px; }
  `
})
export class PayOrderComponent implements OnInit {
  order = input.required<Order>();
  guest = input(false);
  changed = output<void>();
  private payments = inject(PaymentService);
  private guests = inject(GuestOrderService);
  private get api() { return this.guest() ? this.guests : this.payments; }
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  result = signal(this.route.snapshot.queryParamMap.get('payment') ?? '');
  checking = signal(false); busy = signal(false); error = signal('');
  private now = signal(Date.now());
  over = computed(() => { const by = this.order().payBy; return !!by && this.now() > new Date(by).getTime(); });
  heading = computed(() => ({ failed: 'Your payment didn’t go through', cancelled: 'You haven’t paid yet', error: 'We couldn’t open the payment page' } as Record<string, string>)[this.result()] ?? 'Waiting for your payment');

  ngOnInit() {
    const tick = setInterval(() => this.now.set(Date.now()), 15000);
    // Coming back with the browser's Back button restores this page as it was, with the button still busy.
    const back = (e: PageTransitionEvent) => { if (e.persisted) { this.busy.set(false); this.check(1); } };
    window.addEventListener('pageshow', back);
    this.destroyRef.onDestroy(() => { clearInterval(tick); window.removeEventListener('pageshow', back); });
    if (this.result()) void this.router.navigate([], { queryParams: { payment: null }, queryParamsHandling: 'merge', replaceUrl: true });
    if (this.order().payBy && (this.result() === 'success' || this.result() === 'checking')) this.check(5);
  }
  /** Asks the gateway again a few times: its answer can lag a little behind the customer. */
  private check(times: number) {
    if (!this.order().payBy) return;
    this.checking.set(true);
    const again = () => {
      this.changed.emit();
      if (times > 1 && !this.destroyed) setTimeout(() => this.order().payBy ? this.check(times - 1) : this.checking.set(false), 3000); else this.checking.set(false);
    };
    this.api.check(this.order().id).subscribe({ next: again, error: again });
  }
  private destroyed = false;
  constructor() { this.destroyRef.onDestroy(() => this.destroyed = true); }
  pay() {
    this.busy.set(true); this.error.set('');
    this.api.start(this.order().id).subscribe({
      next: r => { if (r.url) location.assign(r.url); else { this.busy.set(false); this.result.set('success'); this.changed.emit(); } },
      error: e => { this.busy.set(false); this.error.set(e?.error?.message || 'The payment page couldn’t be opened. Please try again.'); this.changed.emit(); }
    });
  }
}
