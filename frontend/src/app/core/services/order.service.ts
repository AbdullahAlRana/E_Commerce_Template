import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Order, PagedResult } from '../models';

@Injectable({ providedIn: 'root' })
export class OrderService {
  private base = `${environment.apiUrl}/orders`;
  constructor(private http: HttpClient) {}
  myOrders(page = 1, pageSize = 20): Observable<PagedResult<Order>> { return this.http.get<PagedResult<Order>>(`${this.base}/my`, { params: { page, pageSize } }); }
  get(id: string): Observable<Order> { return this.http.get<Order>(`${this.base}/${id}`); }
  create(data: any): Observable<Order> { return this.http.post<Order>(this.base, data); }
  all(page = 1, pageSize = 20, status?: number | null, search?: string): Observable<PagedResult<Order>> {
    const params: Record<string, string | number> = { page, pageSize };
    if (status !== null && status !== undefined) params['status'] = status;
    if (search?.trim()) params['search'] = search.trim();
    return this.http.get<PagedResult<Order>>(this.base, { params });
  }
  statusCounts(): Observable<Record<string, number>> { return this.http.get<Record<string, number>>(`${this.base}/status-counts`); }
  updateStatus(id: string, data: any): Observable<Order> { return this.http.put<Order>(`${this.base}/${id}/status`, data); }
}