import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Order, ReturnRequest } from '../models';

const KEY = 'everyday.guestOrders';

/** Orders placed without an account. Each has a secret key, from the confirmation email or from placing it in this browser. */
@Injectable({ providedIn: 'root' })
export class GuestOrderService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/guest-orders`;

  create(data: unknown): Observable<Order> { return this.http.post<Order>(this.base, data).pipe(tap(o => { if (o.guestKey) this.keep(o.id, o.guestKey); })); }
  get(id: string) { return this.http.get<Order>(`${this.base}/${id}`, this.with(id)); }
  cancel(id: string) { return this.http.post<Order>(`${this.base}/${id}/cancel`, {}, this.with(id)); }
  start(id: string) { return this.http.post<{ url?: string; paid: boolean }>(`${this.base}/${id}/pay`, {}, this.with(id)); }
  check(id: string) { return this.http.post<{ sure: boolean }>(`${this.base}/${id}/check`, {}, this.with(id)); }
  createReturn(id: string, data: unknown) { return this.http.post<ReturnRequest>(`${this.base}/${id}/returns`, data, this.with(id)); }
  cancelReturn(id: string, returnId: string) { return this.http.post<ReturnRequest>(`${this.base}/${id}/returns/${returnId}/cancel`, {}, this.with(id)); }

  /** Kept in this browser because the payment page sends the shopper back without the key. */
  keep(id: string, key: string) {
    this.now = { ...this.now, [id]: key };
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries({ ...this.read(), [id]: key }).slice(-20)))); } catch { /* storage blocked: works until the tab closes */ }
  }
  has(id: string) { return !!this.key(id); }
  private now: Record<string, string> = {};
  private key(id: string) { return this.now[id] ?? this.read()[id]; }
  private read(): Record<string, string> { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } }
  private with(id: string) { return { headers: new HttpHeaders({ 'X-Order-Key': this.key(id) ?? '' }) }; }
}
