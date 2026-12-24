import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, Subject, finalize, shareReplay, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthResponse, UserInfo } from '../models';

export type Permission = 'orders' | 'products' | 'support' | 'pos' | 'marketing' | 'reports';
/** What a new employee may do; the API has the same list. */
export const STANDARD_PERMISSIONS: Permission[] = ['orders', 'products', 'support', 'pos'];
const STAFF_PAGES: [Permission, string][] = [['reports', '/admin'], ['products', '/admin/products'], ['orders', '/admin/orders'], ['support', '/admin/messages'], ['marketing', '/admin/coupons'], ['pos', '/pos']];

@Injectable({ providedIn: 'root' })
export class AuthService {
  private base = environment.apiUrl;
  accessToken: string | null = null;
  refreshToken: string | null = null;
  user = signal<UserInfo | null>(null);
  private authenticatedSubject = new Subject<void>();
  authenticated$ = this.authenticatedSubject.asObservable();
  private signedOutSubject = new Subject<void>();
  signedOut$ = this.signedOutSubject.asObservable();
  private refreshInFlight: Observable<AuthResponse> | null = null;

  constructor(private http: HttpClient, private router: Router) {
    if (typeof localStorage === 'undefined') return; // rendering on the server: nobody is signed in
    const t = localStorage.getItem('accessToken');
    const r = localStorage.getItem('refreshToken');
    const u = localStorage.getItem('user');
    if (t) this.accessToken = t;
    if (r) this.refreshToken = r;
    if (u) this.user.set(JSON.parse(u));
  }

  register(data: any) {
    return this.http.post<{ email: string; message: string }>(`${this.base}/auth/register`, data);
  }
  /** With `twoFactorRequired` in the answer nobody is signed in yet: send the same details again with a code. */
  login(data: { email: string; password: string; code?: string }) {
    return this.http.post<AuthResponse>(`${this.base}/auth/login`, data).pipe(tap(res => { if (!res.twoFactorRequired) this.store(res); }));
  }
  externalProviders() {
    return this.http.get<{ google: boolean; facebook: boolean }>(`${this.base}/auth/external/providers`);
  }
  externalLoginUrl(provider: 'google' | 'facebook', returnUrl: string) {
    return `${this.base}/auth/external/start/${provider}?returnUrl=${encodeURIComponent(returnUrl)}`;
  }
  methods() { return this.http.get<{ emailPassword: boolean; phoneLogin: boolean; google: boolean; facebook: boolean }>(`${this.base}/auth/methods`); }
  confirmEmail(email: string, token: string) { return this.http.post<AuthResponse>(`${this.base}/auth/confirm-email`, { email, token }).pipe(tap(res => this.store(res))); }
  resendConfirmation(email: string, returnUrl: string) { return this.http.post<{ message: string }>(`${this.base}/auth/resend-confirmation`, { email, returnUrl }); }
  forgotPassword(email: string) { return this.http.post<{ message: string }>(`${this.base}/auth/forgot-password`, { email }); }
  resetPassword(email: string, token: string, newPassword: string) { return this.http.post<{ message: string }>(`${this.base}/auth/reset-password`, { email, token, newPassword }); }
  requestPhoneCode(phoneNumber: string) { return this.http.post<{ message: string }>(`${this.base}/auth/phone/code`, { phoneNumber }); }
  loginWithPhone(phoneNumber: string, code: string) { return this.http.post<AuthResponse>(`${this.base}/auth/phone/login`, { phoneNumber, code }).pipe(tap(res => this.store(res))); }
  sendPhoneVerificationCode(phoneNumber: string) { return this.http.post<{ message: string }>(`${this.base}/auth/phone/verification/code`, { phoneNumber }); }
  confirmPhone(phoneNumber: string, code: string) { return this.http.post<{ message: string }>(`${this.base}/auth/phone/verification/confirm`, { phoneNumber, code }); }
  private store(res: AuthResponse) {
    this.accessToken = res.accessToken;
    this.refreshToken = res.refreshToken;
    this.user.set(res.user);
    localStorage.setItem('accessToken', res.accessToken);
    localStorage.setItem('refreshToken', res.refreshToken);
    localStorage.setItem('user', JSON.stringify(res.user));
    this.authenticatedSubject.next();
  }
  storeExternal(res: AuthResponse) { this.store(res); }
  /** Replace the session with new tokens (after a password change or signing out other devices). */
  applySession(res: AuthResponse) {
    this.accessToken = res.accessToken; this.refreshToken = res.refreshToken; this.user.set(res.user);
    localStorage.setItem('accessToken', res.accessToken); localStorage.setItem('refreshToken', res.refreshToken); localStorage.setItem('user', JSON.stringify(res.user));
  }
  /** Keep the cached user (shown in the header) in step with the latest profile. */
  syncUser(p: { id: string; email: string; firstName: string; lastName: string; phone?: string | null; phoneNumberConfirmed: boolean; roles: string[]; permissions?: string[] }) {
    const current = this.user();
    if (!current || current.id !== p.id) return;
    const updated = { ...current, email: p.email, firstName: p.firstName, lastName: p.lastName, phone: p.phone ?? undefined, phoneNumberConfirmed: p.phoneNumberConfirmed, roles: p.roles, permissions: p.permissions ?? current.permissions };
    this.user.set(updated); localStorage.setItem('user', JSON.stringify(updated));
  }
  /** End the session locally without the redirect (e.g. after deleting the account). */
  clearSession() {
    this.accessToken = null; this.refreshToken = null; this.user.set(null);
    ['accessToken', 'refreshToken', 'user'].forEach(key => localStorage.removeItem(key));
    this.signedOutSubject.next();
  }
  /** Exchange the refresh token for a new token pair. Concurrent 401s share one request. */
  refresh(): Observable<AuthResponse> {
    if (!this.refreshInFlight) {
      this.refreshInFlight = this.http.post<AuthResponse>(`${this.base}/auth/refresh`, { refreshToken: this.refreshToken }).pipe(
        tap(res => { this.accessToken = res.accessToken; this.refreshToken = res.refreshToken; this.user.set(res.user); localStorage.setItem('accessToken', res.accessToken); localStorage.setItem('refreshToken', res.refreshToken); localStorage.setItem('user', JSON.stringify(res.user)); }),
        finalize(() => this.refreshInFlight = null),
        shareReplay({ bufferSize: 1, refCount: false })
      );
    }
    return this.refreshInFlight;
  }
  markPhoneVerified() { const current = this.user(); if (current) { const updated = { ...current, phoneNumberConfirmed: true }; this.user.set(updated); localStorage.setItem('user', JSON.stringify(updated)); } }
  logout() {
    this.accessToken = null;
    this.refreshToken = null;
    this.user.set(null);
    // Only remove our own keys; clear() would wipe unrelated data stored on this origin.
    ['accessToken', 'refreshToken', 'user'].forEach(key => localStorage.removeItem(key));
    this.signedOutSubject.next();
    this.router.navigate(['/login']);
  }
  get isLoggedIn() { return !!this.accessToken; }
  get isAdmin() { return this.user()?.roles?.includes('Admin') ?? false; }
  get isEmployee() { return this.user()?.roles?.includes('Employee') ?? false; }
  get isStaff() { return this.isAdmin || this.isEmployee; }
  /** Whether this member of staff may use a part of the Studio. Administrators may use everything. */
  can(permission: Permission) { return this.isAdmin || (this.isEmployee && (this.user()?.permissions ?? STANDARD_PERMISSIONS).includes(permission)); }
  /** First page of the Studio this person may open. */
  get staffHome() { return STAFF_PAGES.find(([p]) => this.can(p))?.[1] ?? '/'; }
}
