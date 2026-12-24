import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { can } from '../guards/auth.guard';
import { AuthService } from './auth.service';

const user = (roles: string[], permissions?: string[]) => ({ id: '1', email: 'a@example.test', firstName: 'A', lastName: 'B', phoneNumberConfirmed: false, roles, permissions });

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
