import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { PagedResult } from '../models';

export interface Question { id: string; userName: string; text: string; answer?: string; answeredAt?: string; createdAt: string; }
export interface StaffQuestion extends Question { productId: string; productName: string; productSlug: string; }
export interface StockDemand { productId: string; productName: string; productSlug: string; stockQuantity: number; waiting: number; lastRequestedAt: string; }

/** Product questions and back-in-stock requests. */
@Injectable({ providedIn: 'root' })
export class QuestionService {
  private http = inject(HttpClient);
  private api = environment.apiUrl;
  answered(productId: string) { return this.http.get<Question[]>(`${this.api}/products/${productId}/questions`); }
  mineWaiting(productId: string) { return this.http.get<Question[]>(`${this.api}/products/${productId}/questions/mine`); }
  ask(productId: string, text: string) { return this.http.post<Question>(`${this.api}/products/${productId}/questions`, { text }); }
  tellMe(productId: string, email: string, variantId?: string) { return this.http.post<{ message: string }>(`${this.api}/products/${productId}/stock-alerts`, { email, variantId }); }

  // staff
  all(page: number, pageSize: number, answered: boolean) { return this.http.get<PagedResult<StaffQuestion>>(`${this.api}/questions`, { params: { page, pageSize, answered } }); }
  waitingCount() { return this.http.get<{ count: number }>(`${this.api}/questions/waiting-count`); }
  answer(id: string, answer: string) { return this.http.put<StaffQuestion>(`${this.api}/questions/${id}/answer`, { answer }); }
  delete(id: string) { return this.http.delete<void>(`${this.api}/questions/${id}`); }
  demand() { return this.http.get<StockDemand[]>(`${this.api}/stock-alerts`); }
}
