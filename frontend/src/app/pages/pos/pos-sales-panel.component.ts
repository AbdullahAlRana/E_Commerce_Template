import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslatePipe } from '../../core/i18n/t.pipe';
import { IconComponent } from '../admin/ui/icon.component';
import { CARD, CASH, PayMethod, PosApi, SaleDetail, SaleItem, SaleSummary, errorText } from './pos-api';
import { PosDialogDirective } from './pos-dialog.directive';
import { PosSaleRecord } from './pos-local-store';
import { PosPrinter } from './pos-printer';
import { PosShiftService } from './pos-shift.service';

/** Finds past sales, reprints or emails receipts and refunds items. Also shows what is still waiting on this device. */
@Component({
  selector: 'pos-sales-panel', standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule, TranslatePipe, IconComponent, PosDialogDirective],
  styleUrl: './pos-shared.css', changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pos-sales-panel.component.html'
})
export class PosSalesPanelComponent implements OnInit, OnDestroy {
  readonly CASH = CASH; readonly CARD = CARD;
  private api = inject(PosApi);
  private i18n = inject(I18nService);
  readonly printer = inject(PosPrinter);
  readonly shift = inject(PosShiftService);

  currency = input.required<string>(); online = input(true); syncing = input(false);
  local = input.required<PosSaleRecord[]>(); isAdmin = input(false); canRefund = input(false); startOn = input<'store' | 'device'>('store');
  closed = output<void>(); sync = output<void>(); retry = output<PosSaleRecord>(); refunded = output<void>();
  notify = output<{ kind: 'ok' | 'warn' | 'error'; text: string }>();

  tab = signal<'store' | 'device'>('store');
  query = signal(''); review = signal(false);
  list = signal<SaleSummary[]>([]); page = signal(1); pages = signal(1);
  busy = signal(false); error = signal('');
  sale = signal<SaleDetail | null>(null);
  emailTo = signal<string | null>(null);

  refunding = signal(false);
  qty = signal<Record<string, number>>({}); damaged = signal<Record<string, boolean>>({});
  method = signal<PayMethod>(CASH); reason = signal('');
  preview = signal<number | null>(null);
  private refundId = '';
  private timer?: ReturnType<typeof setTimeout>;
  private seq = 0;
  private previewSeq = 0;

  deviceList = computed(() => {
    const q = this.query().trim().toLowerCase();
    const rank = { 'needs-review': 0, queued: 1, synced: 2 };
    return this.local().filter(s => !q || [s.orderNumber, s.transactionId, s.customerName, ...s.items.map(i => i.name)].some(v => v?.toLowerCase().includes(q)))
      .sort((a, b) => rank[a.state] - rank[b.state] || b.recordedAt.localeCompare(a.recordedAt)).slice(0, 200);
  });
  waiting = computed(() => this.local().filter(s => s.state !== 'synced').length);
  refundLines = computed(() => (this.sale()?.items ?? []).filter(i => this.qty()[i.id] > 0).map(i => ({ orderItemId: i.id, quantity: this.qty()[i.id], restock: !this.damaged()[i.id] })));
  canSubmitRefund = computed(() => !this.busy() && this.refundLines().length > 0 && this.preview() != null && this.reason().trim().length >= 2);

  ngOnInit() { this.tab.set(this.online() ? this.startOn() : 'device'); if (this.tab() === 'store') void this.load(1); }
  ngOnDestroy() { clearTimeout(this.timer); }

  show(tab: 'store' | 'device') { this.tab.set(tab); this.error.set(''); if (tab === 'store') void this.load(1); }
  search(v: string) { this.query.set(v); clearTimeout(this.timer); if (this.tab() === 'store') this.timer = setTimeout(() => void this.load(1), 300); }
  toggleReview() { this.review.update(v => !v); void this.load(1); }

  async load(page: number) {
    const seq = ++this.seq;
    this.busy.set(true); this.error.set('');
    try {
      const r = await this.api.sales(this.query().trim(), page, this.review());
      if (seq !== this.seq) return;
      this.list.set(page === 1 ? r.items : [...this.list(), ...r.items]); this.page.set(page); this.pages.set(r.totalPages);
    } catch (e) { if (seq === this.seq) this.error.set(errorText(e, this.i18n.t('pos.requestFailed'))); }
    finally { if (seq === this.seq) this.busy.set(false); }
  }

  private async run(work: () => Promise<unknown>) {
    this.busy.set(true); this.error.set('');
    try { await work(); return true; }
    catch (e) { this.error.set(errorText(e, this.i18n.t('pos.requestFailed'))); return false; }
    finally { this.busy.set(false); }
  }
  openSale(id: string) { void this.run(async () => { this.sale.set(await this.api.sale(id)); this.refunding.set(false); this.emailTo.set(null); }); }
  back() {
    this.error.set('');
    if (this.refunding()) this.refunding.set(false);
    else { this.sale.set(null); if (this.tab() === 'store') void this.load(1); }
  }

  async sendEmail() {
    const sale = this.sale(); const to = this.emailTo()?.trim();
    if (!sale || !to) return;
    if (await this.run(() => this.api.emailReceipt(sale.id, to))) { this.emailTo.set(null); this.notify.emit({ kind: 'ok', text: this.i18n.t('pos.emailSent', { email: to }) }); }
  }
  markReviewed() {
    const sale = this.sale();
    if (sale) void this.run(async () => { await this.api.markReviewed(sale.id); this.sale.set({ ...sale, reviewNote: undefined }); });
  }

  left(i: SaleItem) { return i.quantity - i.refundedQuantity; }
  startRefund() {
    const sale = this.sale();
    if (!sale) return;
    this.refundId = crypto.randomUUID();
    this.qty.set({}); this.damaged.set({}); this.reason.set(''); this.preview.set(null);
    // Money goes back the way it came unless the cashier chooses otherwise.
    this.method.set(sale.payments.every(p => p.method === CARD) ? CARD : CASH);
    this.error.set(''); this.refunding.set(true);
  }
  selectAll() { this.setQty(Object.fromEntries((this.sale()?.items ?? []).map(i => [i.id, this.left(i)]))); }
  step(i: SaleItem, by: number) { this.setQty({ ...this.qty(), [i.id]: Math.max(0, Math.min(this.left(i), (this.qty()[i.id] ?? 0) + by)) }); }
  markDamaged(id: string, on: boolean) { this.damaged.update(d => ({ ...d, [id]: on })); }
  private setQty(next: Record<string, number>) {
    this.qty.set(next); this.preview.set(null);
    const sale = this.sale(); const lines = this.refundLines(); const seq = ++this.previewSeq;
    if (!sale || !lines.length) return;
    this.api.previewRefund(sale.id, lines).then(r => { if (seq === this.previewSeq) this.preview.set(r.amount); }, e => { if (seq === this.previewSeq) this.error.set(errorText(e, this.i18n.t('pos.requestFailed'))); });
  }
  async refund() {
    const sale = this.sale(); const shift = this.shift.current();
    if (!sale || !shift || !this.canSubmitRefund()) return;
    const before = sale.refundedAmount;
    if (!await this.run(async () => this.sale.set(await this.api.refund(sale.id, { transactionId: this.refundId, shiftId: shift.id, items: this.refundLines(), method: this.method(), reason: this.reason().trim() })))) return;
    this.refunding.set(false); this.refunded.emit();
    const amount = new Intl.NumberFormat(this.i18n.lang().code, { style: 'currency', currency: this.currency() }).format(this.sale()!.refundedAmount - before);
    this.notify.emit({ kind: 'ok', text: this.i18n.t(this.method() === CASH ? 'pos.refundDoneCash' : 'pos.refundDoneCard', { amount }) });
  }
  count(s: PosSaleRecord) { return s.items.reduce((n, i) => n + i.quantity, 0); }
}
