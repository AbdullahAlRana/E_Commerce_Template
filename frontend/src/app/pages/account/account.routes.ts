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
      { path: '', title: 'Your account · Everyday', data: { crumbs: [] }, loadComponent: () => import('./overview.component').then(m => m.AccountOverviewComponent) },
      { path: 'orders', title: 'Your orders · Everyday', data: { crumbs: [{ label: 'Orders' }] }, loadComponent: () => import('./orders.component').then(m => m.AccountOrdersComponent) },
      { path: 'orders/:id', title: 'Order details · Everyday', data: { crumbs: [{ label: 'Orders', link: '/account/orders' }, { label: 'Order details' }] }, loadComponent: () => import('./order-detail.component').then(m => m.AccountOrderDetailComponent) },
      { path: 'wishlist', title: 'Wishlist · Everyday', data: { crumbs: [{ label: 'Wishlist' }] }, loadComponent: () => import('./wishlist.component').then(m => m.AccountWishlistComponent) },
      { path: 'addresses', title: 'Addresses · Everyday', data: { crumbs: [{ label: 'Addresses' }] }, loadComponent: () => import('./addresses.component').then(m => m.AccountAddressesComponent) },
      { path: 'profile', title: 'Personal details · Everyday', data: { crumbs: [{ label: 'Personal details' }] }, loadComponent: () => import('./profile.component').then(m => m.AccountProfileComponent) },
      { path: 'security', title: 'Sign-in & security · Everyday', data: { crumbs: [{ label: 'Sign-in & security' }] }, loadComponent: () => import('./security.component').then(m => m.AccountSecurityComponent) },
      { path: 'privacy', title: 'Privacy & data · Everyday', data: { crumbs: [{ label: 'Privacy & data' }] }, loadComponent: () => import('./privacy.component').then(m => m.AccountPrivacyComponent) },
      { path: 'admin', title: 'Admin tools · Everyday', data: { crumbs: [{ label: 'Admin tools' }] }, canActivate: [adminOnly], loadComponent: () => import('./admin-tools.component').then(m => m.AccountAdminToolsComponent) }
    ]
  }
];
