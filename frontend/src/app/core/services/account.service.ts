import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Address, AuthResponse, Order, Product } from '../models';
import { AuthService } from './auth.service';

export interface AccountStats { orders: number; openOrders: number; totalSpent: number; wishlistItems: number; addresses: number; reviews: number; lastOrderAt?: string | null; }
export interface AccountProfile {
  id: string; email: string; emailConfirmed: boolean; firstName: string; lastName: string; phone?: string | null; phoneNumberConfirmed: boolean;
  roles: string[]; isActive: boolean; createdAt: string; hasPassword: boolean; externalLogins: string[]; lockedOut: boolean; stats: AccountStats;
}
export interface CustomerDetails { profile: AccountProfile; recentOrders: Order[]; addresses: Address[]; }

@Injectable({ providedIn: 'root' })
export class AccountService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private base = `${environment.apiUrl}/account`;

  get(): Observable<AccountProfile> { return this.http.get<AccountProfile>(this.base).pipe(tap(p => this.auth.syncUser(p))); }
  update(data: { firstName: string; lastName: string; phone?: string | null }): Observable<AccountProfile> {
    return this.http.put<AccountProfile>(this.base, data).pipe(tap(p => this.auth.syncUser(p)));
  }
  /** Returns a fresh session: other devices are signed out. */
  changePassword(data: { currentPassword?: string; newPassword: string }): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.base}/password`, data).pipe(tap(r => this.auth.applySession(r)));
  }
  changeEmail(data: { newEmail: string; currentPassword?: string }): Observable<{ message: string }> { return this.http.post<{ message: string }>(`${this.base}/email`, data); }
  confirmEmailChange(data: { userId: string; newEmail: string; token: string }): Observable<{ message: string }> { return this.http.post<{ message: string }>(`${this.base}/email/confirm`, data); }
  signOutOthers(): Observable<AuthResponse> { return this.http.post<AuthResponse>(`${this.base}/sign-out-others`, {}).pipe(tap(r => this.auth.applySession(r))); }
  export(): Observable<Blob> { return this.http.get(`${this.base}/export`, { responseType: 'blob' }); }
  delete(data: { currentPassword?: string; confirmation: string }): Observable<void> { return this.http.post<void>(`${this.base}/delete`, data); }

  wishlistProducts(): Observable<Product[]> { return this.http.get<Product[]>(`${environment.apiUrl}/wishlist/products`); }
  wishlistIds(): Observable<string[]> { return this.http.get<string[]>(`${environment.apiUrl}/wishlist`); }
  addToWishlist(productId: string): Observable<void> { return this.http.post<void>(`${environment.apiUrl}/wishlist/${productId}`, {}); }
  removeFromWishlist(productId: string): Observable<void> { return this.http.delete<void>(`${environment.apiUrl}/wishlist/${productId}`); }

  // ---- admin: manage one customer
  customer(id: string): Observable<CustomerDetails> { return this.http.get<CustomerDetails>(`${environment.apiUrl}/users/${id}/details`); }
  updateCustomer(id: string, data: { firstName: string; lastName: string; phone?: string | null }): Observable<AccountProfile> { return this.http.put<AccountProfile>(`${environment.apiUrl}/users/${id}`, data); }
  sendPasswordReset(id: string): Observable<{ message: string }> { return this.http.post<{ message: string }>(`${environment.apiUrl}/users/${id}/password-reset`, {}); }
  verifyEmail(id: string): Observable<void> { return this.http.post<void>(`${environment.apiUrl}/users/${id}/verify-email`, {}); }
  signOutCustomer(id: string): Observable<void> { return this.http.post<void>(`${environment.apiUrl}/users/${id}/sign-out`, {}); }
  unlock(id: string): Observable<void> { return this.http.post<void>(`${environment.apiUrl}/users/${id}/unlock`, {}); }
}
