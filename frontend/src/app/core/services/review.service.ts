import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { PagedResult, Review } from '../models';

export interface StaffReview extends Review { productName: string; productSlug: string; }

export interface ToReview { productId: string; productName: string; productSlug: string; productImage?: string; }

@Injectable({ providedIn: 'root' })
export class ReviewService {
  private base = `${environment.apiUrl}/reviews`;
  constructor(private http: HttpClient) {}
  byProduct(productId: string): Observable<Review[]> { return this.http.get<Review[]>(`${this.base}/product/${productId}`); }
  /** Delivered products this customer hasn't reviewed yet. */
  toReview(): Observable<ToReview[]> { return this.http.get<ToReview[]>(`${this.base}/to-review`); }
  /** Staff: every review, newest first. */
  all(page: number, pageSize: number, rating: number | null, search: string): Observable<PagedResult<StaffReview>> {
    const params: Record<string, string | number> = { page, pageSize };
    if (rating) params['rating'] = rating;
    if (search.trim()) params['search'] = search.trim();
    return this.http.get<PagedResult<StaffReview>>(this.base, { params });
  }
  create(data: any): Observable<Review> { return this.http.post<Review>(this.base, data); }
  delete(id: string): Observable<void> { return this.http.delete<void>(`${this.base}/${id}`); }
}