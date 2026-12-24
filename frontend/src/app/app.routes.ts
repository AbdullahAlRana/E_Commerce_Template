import { Routes } from '@angular/router';
import { catalogMatcher } from './shared/category-link';
import { authGuard, can, staffGuard } from './core/guards/auth.guard';

// Pages without a title here set their own through SeoService.
export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home.component').then(m => m.HomeComponent) },
  { matcher: catalogMatcher, loadComponent: () => import('./pages/products/products.component').then(m => m.ProductsComponent) },
  { path: 'products/:slug', loadComponent: () => import('./pages/product-detail/product-detail.component').then(m => m.ProductDetailComponent) },
  { path: 'cart', title: 'Your bag · Everyday', loadComponent: () => import('./pages/cart/cart.component').then(m => m.CartComponent) },
  { path: 'checkout', title: 'Checkout · Everyday', loadComponent: () => import('./pages/checkout/checkout.component').then(m => m.CheckoutComponent) },
  { path: 'guest-order/:id', title: 'Your order · Everyday', data: { guest: true }, loadComponent: () => import('./pages/guest-order/guest-order.component').then(m => m.GuestOrderComponent) },
  { path: 'orders', redirectTo: 'account/orders', pathMatch: 'full' },
  { path: 'orders/:id', redirectTo: 'account/orders/:id' },
  { path: 'login', title: 'Sign in · Everyday', loadComponent: () => import('./pages/login/login.component').then(m => m.LoginComponent) },
  { path: 'register', title: 'Create an account · Everyday', loadComponent: () => import('./pages/register/register.component').then(m => m.RegisterComponent) },
  { path: 'verify-email', title: 'Verify your email · Everyday', loadComponent: () => import('./pages/verify-email/verify-email.component').then(m => m.VerifyEmailComponent) },
  { path: 'reset-password', title: 'Choose a new password · Everyday', loadComponent: () => import('./pages/reset-password/reset-password.component').then(m => m.ResetPasswordComponent) },
  { path: 'verify-phone', title: 'Verify your phone · Everyday', loadComponent: () => import('./pages/verify-phone/verify-phone.component').then(m => m.VerifyPhoneComponent), canActivate: [authGuard] },
  { path: 'profile', redirectTo: 'account/profile' },
  { path: 'addresses', redirectTo: 'account/addresses' },
  { path: 'wishlist', redirectTo: 'account/wishlist' },
  { path: 'account', loadChildren: () => import('./pages/account/account.routes').then(m => m.ACCOUNT_ROUTES) },
  { path: 'admin', canActivate: [staffGuard], loadChildren: () => import('./pages/admin/admin.routes').then(m => m.ADMIN_ROUTES) },
  { path: 'pos', title: 'Point of sale · Everyday', canActivate: [staffGuard, can('pos')], loadComponent: () => import('./pages/pos/pos.component').then(m => m.PosComponent) },
  { path: 'help/:page', data: { section: 'help' }, loadComponent: () => import('./pages/info/info-page.component').then(m => m.InfoPageComponent) },
  { path: 'legal/:page', data: { section: 'legal' }, loadComponent: () => import('./pages/info/info-page.component').then(m => m.InfoPageComponent) },
  { path: 'contact', loadComponent: () => import('./pages/info/contact.component').then(m => m.ContactComponent) },
  { path: 'track-order', loadComponent: () => import('./pages/track-order/track-order.component').then(m => m.TrackOrderComponent) },
  { path: 'newsletter/unsubscribe', title: 'Email preferences · Everyday', loadComponent: () => import('./pages/info/unsubscribe.component').then(m => m.UnsubscribeComponent) },
  { path: 'bag-reminders/stop', title: 'Email preferences · Everyday', data: { stop: 'bag-reminders/stop' }, loadComponent: () => import('./pages/info/unsubscribe.component').then(m => m.UnsubscribeComponent) },
  { path: '**', loadComponent: () => import('./pages/not-found/not-found.component').then(m => m.NotFoundComponent) }
];
