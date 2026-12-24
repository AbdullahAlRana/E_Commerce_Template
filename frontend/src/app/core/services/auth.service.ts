import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, Subject, catchError, finalize, firstValueFrom, from, of, shareReplay, tap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthResponse, UserInfo } from '../models';

export type Permission = 'orders' | 'products' | 'support' | 'pos' | 'marketing' | 'reports';
/** What a new employee may do; the API has the same list. */
export const STANDARD_PERMISSIONS: Permission[] = ['orders', 'products', 'support', 'pos'];
const STAFF_PAGES: [Permission, string][] = [['reports', '/admin'], ['products', '/admin/products'], ['orders', '/admin/orders'], ['support', '/admin/messages'], ['marketing', '/admin/coupons'], ['pos', '/pos']];

/** The session kept in this browser, or null when there is none or it is damaged. */
function readSession(): AuthResponse | null {
  try {
    const accessToken = localStorage.getItem('accessToken'), refreshToken = localStorage.getItem('refreshToken'), user = JSON.parse(localStorage.getItem('user') ?? 'null') as UserInfo | null;
    return accessToken && refreshToken && user ? { accessToken, refreshToken, user } as AuthResponse : null;
  } catch { return null; }
}
/** Milliseconds until an access token runs out; 0 when it can't be read. */
export function tokenLastsFor(token: string) {
  try { return (JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp: number }).exp * 1000 - Date.now(); } catch { return 0; }
}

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
    const saved = readSession();
    if (saved) this.use(saved);
    // Every tab shares one session: follow what the others do.
    addEventListener('storage', e => { if (e.key === 'accessToken' || e.key === null) this.follow(readSession()); });
  }
  private follow(saved: AuthResponse | null) {
    if (!saved) { if (this.isLoggedIn) this.expire(); return; }
    const mine = this.user()?.id;
    // Somebody else signed in: nothing on this page may still show the previous person's data.
    if (mine && mine !== saved.user.id) { location.reload(); return; }
    this.use(saved);
    if (!mine) this.authenticatedSubject.next();
  }
  private use(res: AuthResponse) { this.accessToken = res.accessToken; this.refreshToken = res.refreshToken; this.user.set(res.user); }
  private save(res: AuthResponse) {
    this.use(res);
    // The access token goes last: other tabs read all three when it changes.
    localStorage.setItem('user', JSON.stringify(res.user)); localStorage.setItem('refreshToken', res.refreshToken); localStorage.setItem('accessToken', res.accessToken);
  }

  register(data: any) {
    return this.http.post<{ email: string; message: string }>(`${this.base}/auth/register`, data);
  }
  /** With `twoFactorRequired` in the answer nobody is signed in yet: send the same details again with a code. */
  login(data: { email: string; password: string; code?: string }) {
    return this.http.post<AuthResponse>(`${this.base}/auth/login`, data).pipe(tap(res => { if (!res.twoFactorRequired) this.store(res); }));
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
    this.save(res);
    this.authenticatedSubject.next();
  }
  storeExternal(res: AuthResponse) { this.store(res); }
  /** Replace the session with new tokens (after a password change or signing out other devices). */
  applySession(res: AuthResponse) { this.save(res); }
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
  /** The session ended by itself or in another tab. Pages that need it lead to sign-in and back; the others carry on as a guest. */
  expire() {
    const url = this.router.url;
    this.clearSession();
    if (/^\/(account|admin|pos|checkout|verify-phone)(?![\w-])/.test(url)) void this.router.navigate(['/login'], { queryParams: { returnUrl: url } });
  }
  /** Exchange the refresh token for a new token pair. Concurrent 401s share one request. */
  refresh(): Observable<AuthResponse> {
    if (!this.refreshInFlight) {
      // Each refresh token works once, so tabs take turns; the later ones find the first one's result.
      const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
      const work = locks ? from(locks.request('everyday.session', async () => firstValueFrom(this.renew())).then(res => res)) : this.renew();
      this.refreshInFlight = work.pipe(finalize(() => this.refreshInFlight = null), shareReplay({ bufferSize: 1, refCount: false }));
    }
    return this.refreshInFlight;
  }
  private renew(): Observable<AuthResponse> {
    const newer = () => { const s = readSession(); return s && s.user.id === this.user()?.id && s.refreshToken !== this.refreshToken ? s : null; };
    const theirs = newer();
    if (theirs) { this.use(theirs); if (tokenLastsFor(theirs.accessToken) > 30_000) return of(theirs); }
    const token = this.refreshToken;
    return this.http.post<AuthResponse>(`${this.base}/auth/refresh`, { refreshToken: token }).pipe(
      // Signed out while waiting: don't come back to life.
      tap(res => { if (this.refreshToken === token) this.save(res); }),
      catchError((e: unknown) => { const s = newer(); if (!s || !(e instanceof HttpErrorResponse) || e.status !== 401) return throwError(() => e); this.use(s); return of(s); })
    );
  }
  markPhoneVerified() { const current = this.user(); if (current) { const updated = { ...current, phoneNumberConfirmed: true }; this.user.set(updated); localStorage.setItem('user', JSON.stringify(updated)); } }
  logout() {
    // Ends this device's session on the server too. The page doesn't wait for it.
    if (this.refreshToken) this.http.post(`${this.base}/auth/logout`, { refreshToken: this.refreshToken }).subscribe({ error: () => undefined });
    this.clearSession();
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
