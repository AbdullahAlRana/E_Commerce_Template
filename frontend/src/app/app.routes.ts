import { Routes } from '@angular/router';
import { authGuard, adminGuard } from './core/guards/auth.guard';
import { HomeComponent } from './pages/home/home.component';

export const routes: Routes = [
  { path: '', title: 'Everyday — Considered essentials for everyday living', component: HomeComponent },
  { path: 'products', title: 'Shop · Everyday', loadComponent: () => import('./pages/products/products.component').then(m => m.ProductsComponent) },
  { path: 'products/:slug', title: 'Everyday', loadComponent: () => import('./pages/product-detail/product-detail.component').then(m => m.ProductDetailComponent) },
  { path: 'cart', title: 'Your bag · Everyday', loadComponent: () => import('./pages/cart/cart.component').then(m => m.CartComponent) },
  { path: 'checkout', title: 'Checkout · Everyday', loadComponent: () => import('./pages/checkout/checkout.component').then(m => m.CheckoutComponent), canActivate: [authGuard] },
  { path: 'orders', redirectTo: 'account/orders', pathMatch: 'full' },
  { path: 'orders/:id', redirectTo: 'account/orders/:id' },
  { path: 'login', title: 'Sign in · Everyday', loadComponent: () => import('./pages/login/login.component').then(m => m.LoginComponent) },
  { path: 'register', title: 'Create an account · Everyday', loadComponent: () => import('./pages/register/register.component').then(m => m.RegisterComponent) },
  { path: 'verify-email', loadComponent: () => import('./pages/verify-email/verify-email.component').then(m => m.VerifyEmailComponent) },
  { path: 'reset-password', loadComponent: () => import('./pages/reset-password/reset-password.component').then(m => m.ResetPasswordComponent) },
  { path: 'verify-phone', loadComponent: () => import('./pages/verify-phone/verify-phone.component').then(m => m.VerifyPhoneComponent), canActivate: [authGuard] },
  { path: 'profile', redirectTo: 'account/profile' },
  { path: 'addresses', redirectTo: 'account/addresses' },
  { path: 'wishlist', redirectTo: 'account/wishlist' },
  { path: 'account', loadChildren: () => import('./pages/account/account.routes').then(m => m.ACCOUNT_ROUTES) },
  { path: 'admin', canActivate: [adminGuard], loadChildren: () => import('./pages/admin/admin.routes').then(m => m.ADMIN_ROUTES) },
  { path: '**', title: 'Page not found · Everyday', loadComponent: () => import('./pages/not-found/not-found.component').then(m => m.NotFoundComponent) }
];
