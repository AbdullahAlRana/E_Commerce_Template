import { Injectable, inject } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { StoreSettingsService } from '../../core/services/store-settings.service';
import { CASH, SaleDetail, ShiftReport, round } from './pos-api';
import { PosSaleRecord, paymentsOf } from './pos-local-store';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v: string) => v.replace(/[&<>"']/g, c => ENTITIES[c]);
type Row = [label: string, value: string, strong?: boolean];

/** Prints receipts and shift reports from a hidden frame, so no pop-up permission is needed. */
@Injectable({ providedIn: 'root' })
export class PosPrinter {
  private i18n = inject(I18nService);
  private store = inject(StoreSettingsService);

  private t = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
  private money = (v: number) => new Intl.NumberFormat(this.i18n.lang().code, { style: 'currency', currency: this.store.settings().currency }).format(v);
  private when = (v: string) => new Date(v).toLocaleString(this.i18n.lang().code, { dateStyle: 'medium', timeStyle: 'short' });

  local(s: PosSaleRecord) {
    this.receipt({
      number: s.orderNumber ?? this.t('pos.offlineReceipt', { id: s.transactionId.slice(0, 8).toUpperCase() }), at: s.recordedAt, cashier: s.cashierName, customer: s.customerName,
      items: s.items.map(i => ({ name: i.name, quantity: i.quantity, unitPrice: i.unitPrice, discountAmount: i.discountAmount ?? 0 })),
      discount: round(s.discountAmount + (s.redeemAmount ?? 0)), tax: s.tax, total: s.total, payments: paymentsOf(s), points: s.loyaltyPointsEarned ?? 0, refunded: 0
    });
  }
  saved(s: SaleDetail) {
    this.receipt({ number: s.orderNumber, at: s.createdAt, cashier: s.cashier, customer: s.customerName, items: s.items, discount: s.discount, tax: s.tax, total: s.total, payments: s.payments, points: s.loyaltyPointsEarned, refunded: s.refundedAmount });
  }

  private receipt(r: {
    number: string; at: string; cashier?: string; customer?: string; items: { name: string; quantity: number; unitPrice: number; discountAmount: number }[];
    discount: number; tax: number; total: number; payments: { method: number; amount: number; tendered?: number | null; reference?: string | null }[]; points: number; refunded: number;
  }) {
    const s = this.store.settings();
    const lines = r.items.map(i => `<tr><td>${esc(i.name)}<br><small>${i.quantity} × ${this.money(i.unitPrice)}${i.discountAmount ? ` (−${this.money(i.discountAmount)})` : ''}</small></td><td>${this.money(i.unitPrice * i.quantity - i.discountAmount)}</td></tr>`).join('');
    const change = round(r.payments.reduce((n, p) => n + Math.max(0, (p.tendered ?? p.amount) - p.amount), 0));
    const rows: Row[] = [[this.t('pos.subtotal'), this.money(r.items.reduce((n, i) => n + i.unitPrice * i.quantity - i.discountAmount, 0))]];
    if (r.discount) rows.push([this.t('pos.discount'), '−' + this.money(r.discount)]);
    rows.push([s.taxLabel, this.money(r.tax)], [this.t('pos.total'), this.money(r.total), true]);
    for (const p of r.payments) rows.push([(p.method === CASH ? this.t('pos.cash') : this.t('pos.card')) + (p.reference ? ` (${p.reference})` : ''), this.money(p.tendered ?? p.amount)]);
    if (change) rows.push([this.t('receipt.change'), this.money(change)]);
    if (r.refunded) rows.push([this.t('pos.refunded'), '−' + this.money(r.refunded), true]);
    if (r.points) rows.push([this.t('receipt.points'), `+${r.points}`]);
    const head = [r.number, this.when(r.at), r.cashier && `${this.t('pos.cashier')}: ${r.cashier}`, r.customer && `${this.t('receipt.customer')}: ${r.customer}`];
    this.print(this.t('receipt.title'), head, `<table>${lines}</table>${this.table(rows)}`, s.receiptFooter);
  }

  shift(r: ShiftReport) {
    const m = this.money;
    const rows: Row[] = [
      [this.t('pos.shift.salesCount'), String(r.salesCount)], [this.t('pos.shift.gross'), m(r.grossSales)], [this.t('pos.discount'), '−' + m(r.discounts)], [this.store.settings().taxLabel, m(r.tax)],
      [this.t('pos.refunds'), '−' + m(r.refunds)], [this.t('pos.shift.net'), m(r.netSales), true],
      [this.t('pos.cash'), m(r.cashSales)], [this.t('pos.card'), m(r.cardSales)],
      [this.t('pos.shift.float'), m(r.openingFloat)], [this.t('pos.shift.payIn'), m(r.paidIn)], [this.t('pos.shift.payOut'), '−' + m(r.paidOut)], [this.t('pos.shift.cashRefunds'), '−' + m(r.cashRefunds)],
      [this.t('pos.shift.expected'), m(r.expectedCash), true]
    ];
    if (r.countedCash != null) rows.push([this.t('pos.shift.counted'), m(r.countedCash)], [this.t('pos.shift.variance'), m(r.variance ?? 0), true]);
    const head = [r.registerName, `${this.t('pos.shift.opened')}: ${this.when(r.openedAt)}${r.openedBy ? ' · ' + r.openedBy : ''}`, r.closedAt && `${this.t('pos.shift.closed')}: ${this.when(r.closedAt)}${r.closedBy ? ' · ' + r.closedBy : ''}`];
    this.print(this.t(r.closedAt ? 'pos.shift.zReport' : 'pos.shift.xReport'), head, this.table(rows), r.closingNote);
  }

  private table(rows: Row[]) { return `<table>${rows.map(([a, b, strong]) => `<tr class="${strong ? 'g' : 't'}"><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</table>`; }

  private print(title: string, head: (string | undefined | null | false | '')[], body: string, footer?: string | null) {
    const lang = this.i18n.lang();
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
    frame.srcdoc = `<!doctype html><html lang="${lang.code}" dir="${lang.dir}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{margin:4mm}body{font:13px ui-monospace,Menlo,Consolas,monospace;max-width:72mm;margin:0 auto;color:#000}header,footer{text-align:center}h1{font:800 20px system-ui;margin:0}p{margin:3px 0}table{width:100%;border-collapse:collapse;margin:8px 0}td{padding:5px 0;border-bottom:1px dashed #999;vertical-align:top}td:last-child{text-align:end;white-space:nowrap;padding-inline-start:8px}.t td{border:0;padding:2px 0}.g td{border:0;border-top:1px solid #000;font-weight:700;font-size:15px;padding:5px 0}footer{margin-top:12px;font-size:11px}</style></head><body><header><h1>${esc(this.store.settings().storeName)}</h1><p>${esc(title)}</p>${head.filter(Boolean).map(h => `<p>${esc(h as string)}</p>`).join('')}</header>${body}${footer ? `<footer>${esc(footer)}</footer>` : ''}</body></html>`;
    frame.onload = () => {
      const w = frame.contentWindow;
      if (!w) return;
      w.onafterprint = () => setTimeout(() => frame.remove(), 500);
      w.focus(); w.print();
    };
    document.body.appendChild(frame);
    setTimeout(() => frame.remove(), 120_000);
  }
}
