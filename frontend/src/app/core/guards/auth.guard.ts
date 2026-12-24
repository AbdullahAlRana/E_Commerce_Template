import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService, Permission } from '../services/auth.service';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isLoggedIn) return true;
  // state.url is the page being requested; router.url would be the page the user is leaving.
  const returnUrl = state.url.startsWith('/') && !state.url.startsWith('//') ? state.url : '/';
  return router.createUrlTree(['/login'], { queryParams: { returnUrl } });
};

export const staffGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isLoggedIn && auth.isStaff) return true;
  if (!auth.isLoggedIn) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  return router.createUrlTree(['/']);
};

/** For staff pages: sends somebody without this permission to the first page they may use. */
export const can = (permission: Permission): CanActivateFn => () => {
  const auth = inject(AuthService);
  return auth.can(permission) ? true : inject(Router).createUrlTree([auth.staffHome]);
};

export const adminOnlyGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isLoggedIn && auth.isAdmin ? true : router.createUrlTree([auth.staffHome]);
};
