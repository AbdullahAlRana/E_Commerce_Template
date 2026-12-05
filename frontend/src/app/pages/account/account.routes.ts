import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { authGuard } from '../../core/guards/auth.guard';
import { AccountComponent } from './account.component';

const adminOnly: CanActivateFn = () => inject(AuthService).isAdmin || inject(Router).createUrlTree(['/account']);

/** Lazy-loaded customer Account area. */
export const ACCOUNT_ROUTES: Routes = [
  // Opened from the confirmation email, possibly while signed out.
  { path: 'confirm-email', title: 'Confirm email · Everyday', loadComponent: () => import('./confirm-email.component').then(m => m.ConfirmEmailComponent) },
  {
    path: '', component: AccountComponent, canActivate: [authGuard],
    children: [
      { path: '', title: 'Your account · Everyday', loadComponent: () => import('./overview.component').then(m => m.AccountOverviewComponent) },
      { path: 'orders', title: 'Your orders · Everyday', loadComponent: () => import('./orders.component').then(m => m.AccountOrdersComponent) },
      { path: 'wishlist', title: 'Wishlist · Everyday', loadComponent: () => import('./wishlist.component').then(m => m.AccountWishlistComponent) },
      { path: 'addresses', title: 'Addresses · Everyday', loadComponent: () => import('./addresses.component').then(m => m.AccountAddressesComponent) },
      { path: 'profile', title: 'Personal details · Everyday', loadComponent: () => import('./profile.component').then(m => m.AccountProfileComponent) },
      { path: 'security', title: 'Sign-in & security · Everyday', loadComponent: () => import('./security.component').then(m => m.AccountSecurityComponent) },
      { path: 'privacy', title: 'Privacy & data · Everyday', loadComponent: () => import('./privacy.component').then(m => m.AccountPrivacyComponent) },
      { path: 'admin', title: 'Admin tools · Everyday', canActivate: [adminOnly], loadComponent: () => import('./admin-tools.component').then(m => m.AccountAdminToolsComponent) }
    ]
  }
];
