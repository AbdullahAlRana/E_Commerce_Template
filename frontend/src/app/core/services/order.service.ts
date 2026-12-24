import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Order, PagedResult, ReturnRequest } from '../models';

export interface OrderTracking {
  orderNumber: string; status: number; createdAt: string; shippedAt?: string; outForDeliveryAt?: string; deliveredAt?: string; expectedDeliveryAt?: string;
  deliveryPartnerName?: string; trackingNumber?: string; trackingUrl?: string; items: { productName: string; productImage?: string; quantity: number }[];
}

@Injectable({ providedIn: 'root' })
export class OrderService {
  private base = `${environment.apiUrl}/orders`;
  constructor(private http: HttpClient) {}
  myOrders(page = 1, pageSize = 20): Observable<PagedResult<Order>> { return this.http.get<PagedResult<Order>>(`${this.base}/my`, { params: { page, pageSize } }); }
  get(id: string): Observable<Order> { return this.http.get<Order>(`${this.base}/${id}`); }
  create(data: any): Observable<Order> { return this.http.post<Order>(this.base, data); }
  /** The customer cancels their own order, before it is packed. */
  cancel(id: string): Observable<Order> { return this.http.post<Order>(`${this.base}/${id}/cancel`, {}); }
  track(orderNumber: string, email: string): Observable<OrderTracking> { return this.http.post<OrderTracking>(`${this.base}/track`, { orderNumber, email }); }
  exportCsv(status: number | null, search: string): Observable<Blob> {
    const params: Record<string, string | number> = {};
    if (status !== null) params['status'] = status;
    if (search.trim()) params['search'] = search.trim();
    return this.http.get(`${this.base}/export`, { params, responseType: 'blob' });
  }
  all(page = 1, pageSize = 20, status?: number | null, search?: string): Observable<PagedResult<Order>> {
    const params: Record<string, string | number> = { page, pageSize };
    if (status !== null && status !== undefined) params['status'] = status;
    if (search?.trim()) params['search'] = search.trim();
    return this.http.get<PagedResult<Order>>(this.base, { params });
  }
  statusCounts(): Observable<Record<string, number>> { return this.http.get<Record<string, number>>(`${this.base}/status-counts`); }
  updateStatus(id: string, data: any): Observable<Order> { return this.http.put<Order>(`${this.base}/${id}/status`, data); }
  updateDelivery(id: string, data: any): Observable<Order> { return this.http.put<Order>(`${this.base}/${id}/delivery`, data); }
  createReturn(orderId: string, data: any): Observable<ReturnRequest> { return this.http.post<ReturnRequest>(`${this.base}/${orderId}/returns`, data); }
  orderReturns(orderId: string): Observable<ReturnRequest[]> { return this.http.get<ReturnRequest[]>(`${this.base}/${orderId}/returns`); }
  returns(page = 1, pageSize = 20, status?: number | null, search?: string): Observable<PagedResult<ReturnRequest>> {
    const params: Record<string, string | number> = { page, pageSize };
    if (status !== null && status !== undefined) params['status'] = status;
    if (search?.trim()) params['search'] = search.trim();
    return this.http.get<PagedResult<ReturnRequest>>(`${environment.apiUrl}/returns`, { params });
  }
  updateReturn(id: string, data: any): Observable<ReturnRequest> { return this.http.put<ReturnRequest>(`${environment.apiUrl}/returns/${id}`, data); }
  cancelReturn(id: string): Observable<ReturnRequest> { return this.http.post<ReturnRequest>(`${environment.apiUrl}/returns/${id}/cancel`, {}); }
}