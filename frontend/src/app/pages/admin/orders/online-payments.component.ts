import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Observable, filter } from 'rxjs';
import { Order } from '../../../core/models';
import { AuthService } from '../../../core/services/auth.service';
import { LiveService } from '../../../core/services/live.service';
import { OnlinePayment, OnlineRefund, PaymentService } from '../../../core/services/payment.service';
import { IconComponent } from '../ui/icon.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { Tone } from '../ui/labels';

const PAY: { label: string; tone: Tone }[] = [{ label: 'Started', tone: 'warning' }, { label: 'Paid', tone: 'success' }, { label: 'Not paid', tone: 'neutral' }, { label: 'Needs review', tone: 'danger' }];
const REFUND: { label: string; tone: Tone }[] = [{ label: 'No answer yet', tone: 'danger' }, { label: 'On its way', tone: 'info' }, { label: 'Returned', tone: 'success' }, { label: 'Failed', tone: 'danger' }];

/** Attempts, refunds and problems of an order paid through the gateway. */
@Component({
  selector: 'studio-online-payments', standalone: true, imports: [CurrencyPipe, DatePipe, FormsModule, IconComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel">
      <div class="head"><h3>Online payment</h3><button type="button" class="btn btn-sm btn-ghost" (click)="run(api.recheck(order().id), 'Checked with the gateway.')" [disabled]="busy()"><s-icon name="refresh" [size]="14" />Check now</button></div>
      @if (order().payBy; as by) { <p class="sub">Not paid yet. Don’t prepare this order. It’s cancelled automatically if nothing arrives by about {{ by | date:'shortTime' }}.</p> }
      @for (p of list(); track p.id) {
        <div class="pay">
          <div class="head"><strong>{{ p.amount | currency:p.currency }}</strong><span class="badge" [class]="'badge badge-' + pay[p.status].tone">{{ pay[p.status].label }}</span></div>
          <p class="sub">{{ p.method || p.provider }} · {{ (p.paidAt || p.createdAt) | date:'MMM d, h:mm a' }}@if (p.bankTransactionId) { · <span class="mono">{{ p.bankTransactionId }}</span> }</p>
          @if (p.attention) { <div class="notice notice-danger"><s-icon name="alert" [size]="17" />{{ p.attention }}</div> }
          @for (r of p.refunds; track r.id) {
            <div class="refund"><div class="head"><span>Refund of {{ r.amount | currency:p.currency }}</span><span class="badge" [class]="'badge badge-' + refund[r.status].tone">{{ refund[r.status].label }}</span></div>
              <p class="sub">{{ r.reason }} · {{ r.createdAt | date:'MMM d, h:mm a' }}</p>
              @if (r.error) { <p class="sub error">{{ r.error }}</p> }
              @if (r.status === 0 && auth.isAdmin) { <div class="actions"><button type="button" class="btn btn-sm btn-ghost" (click)="resolve(r, false)" [disabled]="busy()">Not returned</button><button type="button" class="btn btn-sm btn-primary" (click)="resolve(r, true)" [disabled]="busy()">It was returned</button></div> }
            </div>
          }
          @if (auth.isAdmin && p.refundable > 0) {
            @if (editing() === p.id) {
              <form (ngSubmit)="send(p)">
                <div class="field-row">
                  <div class="field"><label [for]="'rf-' + p.id">Amount ({{ p.currency }})</label><input [id]="'rf-' + p.id" class="input" type="number" name="amount" min="0.01" step="0.01" [max]="p.refundable" [ngModel]="amount()" (ngModelChange)="amount.set(+$event)" /></div>
                  <div class="field"><label [for]="'rr-' + p.id">Reason</label><input [id]="'rr-' + p.id" class="input" name="reason" maxlength="200" [ngModel]="reason()" (ngModelChange)="reason.set($event)" /></div>
                </div>
                <label class="already"><input type="checkbox" name="done" [ngModel]="already()" (ngModelChange)="already.set($event)" /> I already returned this money in the gateway’s panel</label>
                <div class="actions"><button type="button" class="btn btn-ghost" (click)="editing.set('')">Cancel</button><button type="submit" class="btn btn-primary" [disabled]="busy() || !(amount() > 0) || amount() > p.refundable || reason().trim().length < 2">{{ already() ? 'Record refund' : 'Refund' }} {{ amount() | currency:p.currency }}</button></div>
              </form>
            } @else {
              <div class="actions">@if (p.status === 3) { <button type="button" class="btn btn-sm btn-primary" (click)="accept(p)" [disabled]="busy()">Accept payment</button> }<button type="button" class="btn btn-sm btn-ghost" (click)="edit(p)">Refund…</button></div>
            }
          }
        </div>
      } @empty { @if (loaded()) { <p class="sub">The customer hasn’t opened the payment page yet.</p> } }
    </section>
  `,
  styles: `
    .head { display: flex; align-items: center; justify-content: space-between; gap: 10px; } h3, p { margin: 0; }
    .pay { display: grid; gap: 8px; padding-top: 12px; margin-top: 12px; border-top: 1px solid var(--s-border); } .refund { padding: 10px 12px; border-radius: 10px; background: var(--s-surface-2); }
    .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 6px; } .already { display: flex; align-items: center; gap: 8px; min-height: 40px; font-size: 13px; } .error { color: var(--s-danger); }
  `
})
export class OnlinePaymentsComponent {
  order = input.required<Order>();
  readonly api = inject(PaymentService);
  readonly auth = inject(AuthService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  readonly pay = PAY; readonly refund = REFUND;
  list = signal<OnlinePayment[]>([]);
  loaded = signal(false); busy = signal(false); editing = signal(''); amount = signal(0); reason = signal(''); already = signal(false);
  private id = computed(() => this.order().id);
  constructor() {
    effect(() => { this.id(); untracked(() => { this.list.set([]); this.loaded.set(false); this.editing.set(''); this.load(); }); });
    inject(LiveService).order$.pipe(filter(e => e.id === this.id()), takeUntilDestroyed()).subscribe(() => this.load());
  }
  private load() { const id = this.id(); this.api.forOrder(id).subscribe({ next: l => { if (id === this.id()) { this.list.set(l); this.loaded.set(true); } }, error: () => undefined }); }
  edit(p: OnlinePayment) {
    // Completed returns that haven't been paid back yet; the whole payment when the order was cancelled.
    const o = this.order(), sent = p.refunds.filter(r => r.status !== 3).reduce((a, r) => a + r.amount, 0), due = Math.round(((o.refundedAmount ?? 0) - sent) * 100) / 100;
    const returned = o.status !== 5 && !p.attention && due > 0;
    this.amount.set(returned ? Math.min(due, p.refundable) : p.refundable);
    this.reason.set(returned ? 'Returned items' : p.attention ? 'Payment not needed' : o.status === 5 ? 'Order cancelled' : ''); this.already.set(false); this.editing.set(p.id);
  }
  async send(p: OnlinePayment) {
    const sum = `${this.amount().toFixed(2)} ${p.currency}`;
    if (!await this.confirm.ask(this.already() ? { title: `Record a refund of ${sum}?`, message: 'No money is sent from here. The customer is told that the refund was made.', confirmLabel: 'Record refund' }
      : { title: `Refund ${sum}?`, message: 'The money goes back to how the customer paid. This can’t be undone.', confirmLabel: 'Refund', danger: true })) return;
    this.run(this.api.refund(p.id, { amount: this.amount(), reason: this.reason().trim(), alreadyReturned: this.already() }), '', l => {
      this.editing.set(''); const r = l.find(x => x.id === p.id)?.refunds[0];
      if (r && (r.status === 0 || r.status === 3)) this.toast.show(r.error || 'The refund failed.', 'error'); else this.toast.success(r?.status === 1 ? 'Refund sent. We’ll follow it until it arrives.' : 'Refund recorded.');
    });
  }
  async accept(p: OnlinePayment) { if (await this.confirm.ask({ title: 'Accept this payment?', message: p.attention ?? '', confirmLabel: 'Accept payment' })) this.run(this.api.accept(p.id), 'Payment accepted.'); }
  async resolve(r: OnlineRefund, returned: boolean) {
    if (await this.confirm.ask({ title: returned ? 'Mark as returned?' : 'Mark as not returned?', message: 'Check the gateway’s panel first. If you mark it as not returned, the amount can be refunded again.', confirmLabel: returned ? 'It was returned' : 'Not returned', danger: !returned })) this.run(this.api.resolveRefund(r.id, returned), 'Refund updated.');
  }
  run(call: Observable<OnlinePayment[]>, done: string, then?: (l: OnlinePayment[]) => void) {
    this.busy.set(true);
    call.subscribe({ next: l => { this.busy.set(false); this.list.set(l); if (done) this.toast.success(done); then?.(l); }, error: e => { this.busy.set(false); this.toast.error(e, 'That didn’t work. Please try again.'); this.load(); } });
  }
}
