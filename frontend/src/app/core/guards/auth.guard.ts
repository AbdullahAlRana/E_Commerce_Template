import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isLoggedIn) return true;
  // state.url is the page being requested; router.url would be the page the user is leaving.
  const returnUrl = state.url.startsWith('/') && !state.url.startsWith('//') ? state.url : '/';
  return router.createUrlTree(['/login'], { queryParams: { returnUrl } });
};

export const adminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isLoggedIn && auth.isAdmin) return true;
  router.navigate(['/']);
  return false;
};
