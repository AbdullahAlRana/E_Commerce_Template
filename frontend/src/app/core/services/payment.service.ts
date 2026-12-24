import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface PaymentOptions { online: boolean; test: boolean; minutesToPay: number; }
export interface OnlineRefund { id: string; amount: number; reason: string; status: number; gatewayReference?: string; error?: string; createdAt: string; completedAt?: string; }
export interface OnlinePayment {
  id: string; provider: string; transactionId: string; status: number; amount: number; currency: string; method?: string; bankTransactionId?: string;
  createdAt: string; paidAt?: string; attention?: string; refundable: number; refunds: OnlineRefund[];
}

/** Payments on the gateway's own page. This app never sees a card number. */
@Injectable({ providedIn: 'root' })
export class PaymentService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/payments`;
  options(): Observable<PaymentOptions> { return this.http.get<PaymentOptions>(`${this.base}/options`); }
  /** The page to send the customer to, or `paid` when the money is already here. */
  start(orderId: string): Observable<{ url?: string; paid: boolean }> { return this.http.post<{ url?: string; paid: boolean }>(`${this.base}/orders/${orderId}/start`, {}); }
  check(orderId: string): Observable<{ sure: boolean }> { return this.http.post<{ sure: boolean }>(`${this.base}/orders/${orderId}/check`, {}); }
  // Staff
  forOrder(orderId: string): Observable<OnlinePayment[]> { return this.http.get<OnlinePayment[]>(`${this.base}/orders/${orderId}`); }
  recheck(orderId: string): Observable<OnlinePayment[]> { return this.http.post<OnlinePayment[]>(`${this.base}/orders/${orderId}/recheck`, {}); }
  refund(id: string, body: { amount: number; reason: string; alreadyReturned: boolean }): Observable<OnlinePayment[]> { return this.http.post<OnlinePayment[]>(`${this.base}/${id}/refund`, body); }
  accept(id: string): Observable<OnlinePayment[]> { return this.http.post<OnlinePayment[]>(`${this.base}/${id}/accept`, {}); }
  resolveRefund(id: string, returned: boolean): Observable<OnlinePayment[]> { return this.http.put<OnlinePayment[]>(`${this.base}/refunds/${id}`, { returned }); }
}
