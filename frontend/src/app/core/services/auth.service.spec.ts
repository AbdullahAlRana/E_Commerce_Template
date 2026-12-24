import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { can } from '../guards/auth.guard';
import { AuthService } from './auth.service';

const user = (roles: string[], permissions?: string[]) => ({ id: '1', email: 'a@example.test', firstName: 'A', lastName: 'B', phoneNumberConfirmed: false, roles, permissions });

const session = (n: string, who = user(['Customer'])) => ({ accessToken: 'access-' + n, refreshToken: 'refresh-' + n, user: who });
const store = (s: ReturnType<typeof session>) => { localStorage.setItem('user', JSON.stringify(s.user)); localStorage.setItem('refreshToken', s.refreshToken); localStorage.setItem('accessToken', s.accessToken); };
const settle = () => new Promise(done => setTimeout(done));

describe('One session, several tabs', () => {
  let auth: AuthService, http: HttpTestingController, api: HttpClient;
  const url = (path: string) => environment.apiUrl + path;
  const refused = { status: 401, statusText: 'Unauthorized' };
  beforeEach(() => {
    localStorage.clear(); store(session('1'));
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()] });
    auth = TestBed.inject(AuthService); http = TestBed.inject(HttpTestingController); api = TestBed.inject(HttpClient);
  });

  it('renews once for several calls and sends them again', async () => {
    const got: unknown[] = [];
    api.get(url('/a')).subscribe(x => got.push(x)); api.get(url('/b')).subscribe(x => got.push(x));
    http.expectOne(url('/a')).flush('', refused); http.expectOne(url('/b')).flush('', refused); await settle();
    http.expectOne(url('/auth/refresh')).flush(session('2')); await settle();
    for (const p of ['/a', '/b']) { const r = http.expectOne(url(p)); expect(r.request.headers.get('Authorization')).toBe('Bearer access-2'); r.flush(p); }
    expect(got).toEqual(['/a', '/b']); expect(localStorage.getItem('refreshToken')).toBe('refresh-2');
  });

  it('uses what another tab renewed instead of signing out', async () => {
    let ok = false;
    api.get(url('/a')).subscribe(() => ok = true);
    http.expectOne(url('/a')).flush('', refused); await settle();
    const renew = http.expectOne(url('/auth/refresh'));
    store(session('2')); renew.flush('', refused); await settle();
    http.expectOne(url('/a')).flush({});
    expect(ok).toBe(true); expect(auth.accessToken).toBe('access-2');
  });

  it('ends the session only when the store refuses it', async () => {
    let ended = 0; auth.signedOut$.subscribe(() => ended++);
    const call = async (answer: { status: number; statusText: string }) => {
      api.get(url('/a')).subscribe({ error: () => undefined }); http.expectOne(url('/a')).flush('', refused); await settle();
      http.expectOne(url('/auth/refresh')).flush('', answer); await settle();
    };
    await call({ status: 503, statusText: 'Unavailable' }); expect([auth.isLoggedIn, ended]).toEqual([true, 0]);
    await call(refused); expect([auth.isLoggedIn, ended, localStorage.getItem('accessToken')]).toEqual([false, 1, null]);
  });

  it('follows sign-out and renewal in other tabs', () => {
    store(session('2')); dispatchEvent(new StorageEvent('storage', { key: 'accessToken' }));
    expect(auth.accessToken).toBe('access-2');
    localStorage.clear(); dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(auth.isLoggedIn).toBe(false);
  });

  it('tells the store when this device signs out', () => {
    auth.logout();
    const r = http.expectOne(url('/auth/logout')); expect(r.request.body).toEqual({ refreshToken: 'refresh-1' });
    expect(auth.isLoggedIn).toBe(false);
  });
});

describe('Signing in and permissions', () => {
  let auth: AuthService, http: HttpTestingController;
  beforeEach(() => { localStorage.clear(); TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] }); auth = TestBed.inject(AuthService); http = TestBed.inject(HttpTestingController); });

  it('is not signed in until the code was right', () => {
    auth.login({ email: 'a@example.test', password: 'x' }).subscribe();
    http.expectOne(`${environment.apiUrl}/auth/login`).flush({ twoFactorRequired: true, accessToken: '', refreshToken: '' });
    expect(auth.isLoggedIn).toBe(false);
    expect(localStorage.getItem('accessToken')).toBeNull();
    auth.login({ email: 'a@example.test', password: 'x', code: '123456' }).subscribe();
    http.expectOne(`${environment.apiUrl}/auth/login`).flush({ accessToken: 't', refreshToken: 'r', user: user(['Admin']) });
    expect(auth.isLoggedIn).toBe(true);
  });

  it('lets staff open only what they may use', () => {
    auth.user.set(user(['Employee'], ['support']));
    expect([auth.can('support'), auth.can('orders'), auth.staffHome]).toEqual([true, false, '/admin/messages']);
    const go = TestBed.runInInjectionContext(() => can('orders')(null!, null!));
    expect(TestBed.inject(Router).serializeUrl(go as never)).toBe('/admin/messages');
    auth.user.set(user(['Admin']));
    expect(auth.can('reports')).toBe(true);
    auth.user.set(user(['Customer'], ['orders']));
    expect([auth.can('orders'), auth.staffHome]).toEqual([false, '/']);
  });
});
