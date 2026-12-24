import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';

const withToken = (req: HttpRequest<unknown>, token: string | null) =>
  token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  // Confirming a phone number happens while signed in, so it is an ordinary call.
  const isAuthCall = /\/auth\/(?!phone\/verification\/)/.test(req.url);
  return next(withToken(req, auth.accessToken)).pipe(
    catchError((error: unknown) => {
      // The access token lasts 60 minutes. On a 401, swap the refresh token for a new pair once and retry;
      // if that fails too the session is over, so sign out instead of leaving every page silently broken.
      if (!(error instanceof HttpErrorResponse) || error.status !== 401 || isAuthCall || !auth.refreshToken) return throwError(() => error);
      return auth.refresh().pipe(
        switchMap(res => next(withToken(req, res.accessToken))),
        catchError(refreshError => {
          // Only a refused refresh token ends the session. A network drop or server error must not sign a cashier out mid-shift.
          if (refreshError instanceof HttpErrorResponse && refreshError.url?.includes('/auth/refresh') && refreshError.status >= 400 && refreshError.status < 500 && refreshError.status !== 408 && refreshError.status !== 429) auth.expire();
          return throwError(() => refreshError);
        })
      );
    })
  );
};
