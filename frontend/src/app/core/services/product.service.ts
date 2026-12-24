import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Product, PagedResult } from '../models';

export interface HomeProducts { picks: Product[]; popular: Product[]; onSale: Product[]; newest: Product[]; }

@Injectable({ providedIn: 'root' })
export class ProductService {
  private base = `${environment.apiUrl}/products`;
  constructor(private http: HttpClient) {}
  getAll(params: any = {}): Observable<PagedResult<Product>> {
    // Drop unset filters: HttpClient would otherwise send them as the string "undefined".
    const cleaned = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    return this.http.get<PagedResult<Product>>(this.base, { params: cleaned as any });
  }
  /** The homepage lists; everything in them is in stock. */
  home(): Observable<HomeProducts> { return this.http.get<HomeProducts>(`${this.base}/home`); }
  related(id: string, take = 8): Observable<Product[]> { return this.http.get<Product[]>(`${this.base}/${id}/related`, { params: { take } }); }
  /** What people bought along with these, or similar products when `boughtTogether` is false. */
  boughtTogether(ids: string[], take = 6): Observable<{ boughtTogether: boolean; products: Product[] }> { return this.http.get<{ boughtTogether: boolean; products: Product[] }>(`${this.base}/bought-together`, { params: { ids, take } }); }
  /** Product page lookup by URL name. */
  getBySlug(slug: string): Observable<Product> { return this.http.get<Product>(`${this.base}/by-slug/${encodeURIComponent(slug)}`); }
  get(id: string): Observable<Product> { return this.http.get<Product>(`${this.base}/${id}`); }
  exportCsv(): Observable<Blob> { return this.http.get(`${this.base}/export`, { responseType: 'blob' }); }
  create(data: any): Observable<Product> { return this.http.post<Product>(this.base, data); }
  update(id: string, data: any): Observable<Product> { return this.http.put<Product>(`${this.base}/${id}`, data); }
  delete(id: string): Observable<void> { return this.http.delete<void>(`${this.base}/${id}`); }
}