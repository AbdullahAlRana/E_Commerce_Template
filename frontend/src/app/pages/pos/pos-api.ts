import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { PagedResult } from '../../core/models';
import { StoreSettings } from '../../core/services/store-settings.service';
import { PosMembershipRecord, PosSaleRecord, paymentsOf } from './pos-local-store';

export const CASH = 5;
export const CARD = 6;
export type PayMethod = typeof CASH | typeof CARD;

export interface SaleItem { id: string; productId: string; name: string; unitPrice: number; quantity: number; discountAmount: number; total: number; refundedQuantity: number; }
export interface SalePayment { method: PayMethod; amount: number; tendered?: number | null; reference?: string | null; }
export interface SaleRefund { id: string; method: PayMethod; amount: number; reason: string; createdAt: string; refundedBy?: string; }
export interface SaleDetail {
  id: string; orderNumber: string; posTransactionId: string; status: number; subTotal: number; discount: number; tax: number; total: number; refundedAmount: number; createdAt: string;
  loyaltyPointsEarned: number; loyaltyPointsRedeemed: number; memberPoints: number; customerName?: string; customerEmail?: string; customerPhone?: string;
  cashier?: string; registerName?: string; note?: string; reviewNote?: string; items: SaleItem[]; payments: SalePayment[]; refunds: SaleRefund[];
}
export interface SaleSummary { id: string; orderNumber: string; posTransactionId: string; createdAt: string; status: number; paymentMethod: PayMethod; total: number; refundedAmount: number; itemCount: number; customerName?: string; cashier?: string; needsReview: boolean; }
export interface CashMovement { id: string; type: 0 | 1; amount: number; reason: string; createdAt: string; }
export interface ShiftReport {
  id: string; registerName: string; openedByUserId: string; openedBy?: string; closedBy?: string; openedAt: string; closedAt?: string | null; openingFloat: number;
  salesCount: number; itemsSold: number; grossSales: number; discounts: number; tax: number; salesTotal: number; cashSales: number; cardSales: number;
  refundCount: number; refunds: number; cashRefunds: number; cardRefunds: number; paidIn: number; paidOut: number; netSales: number;
  expectedCash: number; countedCash?: number | null; variance?: number | null; closingNote?: string | null; movements: CashMovement[];
}
export interface ShiftSummary { id: string; registerName: string; openedBy?: string; openedAt: string; closedAt?: string | null; expectedCash?: number; countedCash?: number; variance?: number | null; }
export interface RefundLine { orderItemId: string; quantity: number; restock: boolean; }

@Injectable({ providedIn: 'root' })
export class PosApi {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/pos`;

  config() { return firstValueFrom(this.http.get<StoreSettings>(`${this.base}/config`)); }
  membership(email: string, phone: string) {
    const params: Record<string, string> = {};
    if (email) params['email'] = email;
    if (phone) params['phone'] = phone;
    return firstValueFrom(this.http.get<PosMembershipRecord>(`${this.base}/membership`, { params }));
  }
  recordSale(sale: PosSaleRecord, shiftId: string | null) {
    return firstValueFrom(this.http.post<SaleDetail>(`${this.base}/sales`, {
      transactionId: sale.transactionId,
      items: sale.items.map(i => ({ productId: i.productId, variantId: i.variantId ?? null, quantity: i.quantity, expectedUnitPrice: i.unitPrice, discountAmount: i.discountAmount ?? 0 })),
      payments: paymentsOf(sale), discountAmount: sale.discountAmount, capturedTax: sale.tax,
      redeemPoints: sale.redeemPoints ?? 0, redeemAmount: sale.redeemAmount ?? 0,
      shiftId, cashierId: sale.cashierId ?? null, note: sale.note || null,
      customerName: sale.customerName || null, customerPhone: sale.customerPhone || null, customerEmail: sale.customerEmail || null,
      recordedAt: sale.recordedAt
    }));
  }
  sales(search: string, page: number, review: boolean) { return firstValueFrom(this.http.get<PagedResult<SaleSummary>>(`${this.base}/sales`, { params: { search, page, pageSize: 25, review } })); }
  sale(id: string) { return firstValueFrom(this.http.get<SaleDetail>(`${this.base}/sales/${id}`)); }
  previewRefund(id: string, items: RefundLine[]) { return firstValueFrom(this.http.post<{ amount: number }>(`${this.base}/sales/${id}/refunds/preview`, { items })); }
  refund(id: string, body: { transactionId: string; shiftId: string; items: RefundLine[]; method: PayMethod; reason: string }) { return firstValueFrom(this.http.post<SaleDetail>(`${this.base}/sales/${id}/refunds`, body)); }
  emailReceipt(id: string, email: string) { return firstValueFrom(this.http.post(`${this.base}/sales/${id}/email`, { email })); }
  markReviewed(id: string) { return firstValueFrom(this.http.post(`${this.base}/sales/${id}/reviewed`, {})); }

  currentShift(register: string) { return firstValueFrom(this.http.get<ShiftReport | null>(`${this.base}/shifts/current`, { params: { register } })); }
  shift(id: string) { return firstValueFrom(this.http.get<ShiftReport>(`${this.base}/shifts/${id}`)); }
  shifts(page: number) { return firstValueFrom(this.http.get<PagedResult<ShiftSummary>>(`${this.base}/shifts`, { params: { page, pageSize: 15 } })); }
  openShift(body: { id: string; registerName: string; openingFloat: number; openedAt: string }) { return firstValueFrom(this.http.post<ShiftReport>(`${this.base}/shifts`, body)); }
  addMovement(id: string, body: { id: string; type: 0 | 1; amount: number; reason: string }) { return firstValueFrom(this.http.post<ShiftReport>(`${this.base}/shifts/${id}/movements`, body)); }
  closeShift(id: string, body: { countedCash: number; note: string | null }) { return firstValueFrom(this.http.post<ShiftReport>(`${this.base}/shifts/${id}/close`, body)); }
}

/** The connection, the session or the server is the problem, so the same request can succeed later. */
export function isRetryable(e: unknown) {
  const status = (e as HttpErrorResponse)?.status ?? 0;
  return !status || status === 401 || status === 408 || status === 429 || status >= 500;
}

/** The server's own explanation when there is one. (HttpErrorResponse is not an Error, and its message is technical.) */
export function errorText(e: unknown, fallback: string): string {
  if (e instanceof HttpErrorResponse) {
    if (typeof e.error?.message === 'string') return e.error.message;
    const first = e.error?.errors && Object.values(e.error.errors as Record<string, string[]>)[0]?.[0];
    return first || fallback;
  }
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Half-up rounding that is not thrown off by binary fractions (1.005 → 1.01). */
export function round(n: number, decimals = 2) {
  const f = 10 ** decimals;
  return Math.round(+(n * f).toFixed(6)) / f;
}

/** Minor-unit digits, capped at the two the store records. */
export function currencyDecimals(code: string) {
  try { return Math.min(2, new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2); } catch { return 2; }
}
