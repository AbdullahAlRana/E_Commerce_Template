import { Routes } from '@angular/router';
import { AdminComponent } from './admin.component';
import { adminOnlyGuard } from '../../core/guards/auth.guard';

/** Lazy-loaded: none of the Studio's code ships in the storefront's initial bundle. */
export const ADMIN_ROUTES: Routes = [
  {
    path: '', component: AdminComponent,
    children: [
      { path: '', canActivate: [adminOnlyGuard], data: { title: 'Dashboard', subtitle: 'How the store is doing over the last 30 days' }, loadComponent: () => import('./dashboard/admin-dashboard.component').then(m => m.AdminDashboardComponent) },
      { path: 'products', data: { title: 'Products', subtitle: 'Your catalog, pricing and inventory' }, loadComponent: () => import('./products/admin-products.component').then(m => m.AdminProductsComponent) },
      { path: 'categories', data: { title: 'Categories', subtitle: 'How products are grouped in the store' }, loadComponent: () => import('./categories/admin-categories.component').then(m => m.AdminCategoriesComponent) },
      { path: 'brands', data: { title: 'Brands', subtitle: 'Makers and labels you carry' }, loadComponent: () => import('./brands/admin-brands.component').then(m => m.AdminBrandsComponent) },
      { path: 'orders', data: { title: 'Orders', subtitle: 'Track, fulfil and update customer orders' }, loadComponent: () => import('./orders/admin-orders.component').then(m => m.AdminOrdersComponent) },
      { path: 'deliveries', data: { title: 'Deliveries', subtitle: 'Courier partners who carry orders to the door' }, loadComponent: () => import('./deliveries/admin-deliveries.component').then(m => m.AdminDeliveriesComponent) },
      { path: 'coupons', canActivate: [adminOnlyGuard], data: { title: 'Coupons', subtitle: 'Discount codes and promotions' }, loadComponent: () => import('./coupons/admin-coupons.component').then(m => m.AdminCouponsComponent) },
      { path: 'settings', canActivate: [adminOnlyGuard], data: { title: 'Settings', subtitleKey: 'settings.subtitle', subtitle: 'Currency, language, tax, delivery and register preferences' }, loadComponent: () => import('./settings/admin-settings.component').then(m => m.AdminSettingsComponent) },
      { path: 'users', canActivate: [adminOnlyGuard], data: { title: 'Customers', subtitle: 'Accounts, roles and access' }, loadComponent: () => import('./users/admin-users.component').then(m => m.AdminUsersComponent) }
    ]
  }
];
