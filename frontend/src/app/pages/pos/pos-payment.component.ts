import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '../../core/i18n/t.pipe';
import { IconComponent } from '../admin/ui/icon.component';
import { PosDialogDirective } from './pos-dialog.directive';
import { PosPaymentLine } from './pos-local-store';
import { CARD, CASH, PayMethod, currencyDecimals, round } from './pos-api';

/** Takes one or more tenders until the ticket is covered. An amount below what is due becomes a part payment. */
@Component({
  selector: 'pos-payment', standalone: true,
  imports: [CurrencyPipe, FormsModule, TranslatePipe, IconComponent, PosDialogDirective],
  styleUrl: './pos-shared.css', changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="modal pay" posDialog aria-labelledby="pay-title">
    <header><h3 id="pay-title">{{ 'pos.takePayment' | t }}</h3><button class="x" type="button" [attr.aria-label]="'pos.close' | t" (click)="cancel()"><s-icon name="close" [size]="16" /></button></header>
    <div class="due"><small>{{ (paid().length ? 'pos.remaining' : 'pos.amountDue') | t }}</small><strong>{{ remaining() | currency:currency() }}</strong>
      @if (paid().length) { <span>{{ 'pos.ofTotal' | t:{ amount: (total() | currency:currency()) ?? '' } }}</span> }</div>

    @for (p of paid(); track $index) {
      <div class="paid-row"><s-icon [name]="p.method === CASH ? 'banknote' : 'card'" /><span>{{ (p.method === CASH ? 'pos.cash' : 'pos.card') | t }}@if (p.reference) { · {{ p.reference }} }</span><b>{{ p.amount | currency:currency() }}</b>
        <button class="x" type="button" [attr.aria-label]="'pos.remove' | t" (click)="removePaid($index)"><s-icon name="close" [size]="14" /></button></div>
    }

    <div class="methods" role="group">
      <button type="button" [class.on]="method() === CASH" [attr.aria-pressed]="method() === CASH" (click)="choose(CASH)"><s-icon name="banknote" [size]="22" />{{ 'pos.cash' | t }}</button>
      <button type="button" [class.on]="method() === CARD" [attr.aria-pressed]="method() === CARD" (click)="choose(CARD)"><s-icon name="card" [size]="22" />{{ 'pos.cardTerminal' | t }}</button>
    </div>

    <label class="tender"><small>{{ (method() === CASH ? 'pos.cashReceived' : 'pos.cardAmount') | t }}</small>
      <input data-autofocus type="text" autocomplete="off" [attr.inputmode]="touch ? 'none' : 'decimal'" [placeholder]="remaining().toFixed(decimals())" [ngModel]="entry()" (ngModelChange)="type($event)" (keydown.enter)="submit()" />
    </label>
    @if (method() === CASH) {
      <div class="quick">
        <button type="button" (click)="entry.set('')">{{ 'pos.exact' | t }}</button>
        @for (v of quickCash(); track v) { <button type="button" (click)="entry.set('' + v)">{{ v | currency:currency():'symbol':'1.0-0' }}</button> }
      </div>
    }
    <div class="keypad">@for (k of keys; track k) { <button type="button" [attr.aria-label]="k === '⌫' ? ('pos.backspace' | t) : k" [disabled]="k === '.' && !decimals()" (click)="press(k)">@if (k === '⌫') { <s-icon name="backspace" [size]="20" /> } @else { {{ k }} }</button> }</div>

    @if (method() === CARD) {
      <input class="input full" type="text" maxlength="12" autocomplete="off" [placeholder]="'pos.approvalCode' | t" [attr.aria-label]="'pos.approvalCode' | t" [ngModel]="reference()" (ngModelChange)="reference.set($event)" />
      <label class="confirm"><input type="checkbox" [ngModel]="approved()" (ngModelChange)="approved.set($event)" /> {{ 'pos.terminalApproved' | t }}</label>
      <p class="fine">{{ 'pos.noCardNumbers' | t }}</p>
      @if (value() > remaining()) { <div class="change short"><span>{{ 'pos.cardTooMuch' | t }}</span></div> }
    } @else {
      <div class="change"><span>{{ 'pos.changeDue' | t }}</span><b>{{ change() | currency:currency() }}</b></div>
    }

    <button class="btn primary big full" type="button" [disabled]="!canSubmit()" (click)="submit()">
      {{ saving() ? ('pos.saving' | t) : partial() ? ('pos.addPart' | t:{ amount: (value() | currency:currency()) ?? '' }) : ((online() ? 'pos.completeSale' : 'pos.recordOffline') | t) }} <kbd>F9</kbd>
    </button>
  </div>`
})
export class PosPaymentComponent {
  readonly CASH = CASH; readonly CARD = CARD;
  readonly keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];
  /** Touch registers use the on-screen keypad here, so the system keyboard stays out of the way. */
  readonly touch = matchMedia('(pointer: coarse)').matches;
  total = input.required<number>(); currency = input.required<string>(); online = input(true); saving = input(false);
  complete = output<PosPaymentLine[]>(); cancelled = output<{ cardTaken: boolean }>();

  method = signal<PayMethod>(CASH);
  entry = signal(''); reference = signal(''); approved = signal(false);
  paid = signal<PosPaymentLine[]>([]);

  decimals = computed(() => currencyDecimals(this.currency()));
  remaining = computed(() => round(this.total() - this.paid().reduce((s, p) => s + p.amount, 0)));
  value = computed(() => this.entry() === '' || this.entry() === '.' ? this.remaining() : round(Number(this.entry())));
  partial = computed(() => this.value() < this.remaining());
  change = computed(() => round(Math.max(0, this.value() - this.remaining())));
  canSubmit = computed(() => !this.saving() && (!this.partial() || this.value() > 0) && (this.method() === CASH || (this.approved() && this.value() <= this.remaining())));
  quickCash = computed(() => {
    const t = this.remaining();
    const set = new Set<number>([Math.ceil(t)]);
    for (const step of [5, 10, 20, 50, 100, 500, 1000]) set.add(Math.ceil(t / step) * step);
    return [...set].filter(v => v > t).sort((a, b) => a - b).slice(0, 4);
  });

  choose(m: PayMethod) { this.method.set(m); this.entry.set(''); this.approved.set(false); this.reference.set(''); }
  type(v: string) {
    const next = v.replace(',', '.').replace(/[^\d.]/g, '');
    const ok = new RegExp(`^\\d{0,9}(\\.\\d{0,${this.decimals()}})?$`).test(next);
    const keep = ok ? next : this.entry();
    this.entry.set(v); this.entry.set(keep);
  }
  press(k: string) { this.type(k === '⌫' ? this.entry().slice(0, -1) : this.entry() + k); }
  removePaid(i: number) { this.paid.update(list => list.filter((_, n) => n !== i)); }

  submit() {
    if (!this.canSubmit()) return;
    const amount = Math.min(this.value(), this.remaining());
    const line: PosPaymentLine = this.method() === CASH
      ? { method: CASH, amount, tendered: this.value() }
      : { method: CARD, amount, reference: this.reference().trim() || null };
    if (this.partial()) { this.paid.update(list => [...list, line]); this.choose(line.method === CASH ? CARD : CASH); }
    else this.complete.emit([...this.paid(), line]);
  }
  cancel() { if (!this.saving()) this.cancelled.emit({ cardTaken: this.paid().some(p => p.method === CARD) }); }
}
