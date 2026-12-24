import { Routes } from '@angular/router';
import { AdminComponent } from './admin.component';
import { adminOnlyGuard, can } from '../../core/guards/auth.guard';

/** Lazy-loaded: none of the Studio's code ships in the storefront's initial bundle. */
export const ADMIN_ROUTES: Routes = [
  {
    path: '', component: AdminComponent,
    children: [
      { path: '', canActivate: [can('reports')], data: { title: 'Dashboard', subtitle: 'How the store is doing over the last 30 days' }, loadComponent: () => import('./dashboard/admin-dashboard.component').then(m => m.AdminDashboardComponent) },
      { path: 'products', canActivate: [can('products')], data: { title: 'Products', subtitle: 'Your catalog, pricing and inventory' }, loadComponent: () => import('./products/admin-products.component').then(m => m.AdminProductsComponent) },
      { path: 'categories', canActivate: [can('products')], data: { title: 'Categories', subtitle: 'How products are grouped in the store' }, loadComponent: () => import('./categories/admin-categories.component').then(m => m.AdminCategoriesComponent) },
      { path: 'brands', canActivate: [can('products')], data: { title: 'Brands', subtitle: 'Makers and labels you carry' }, loadComponent: () => import('./brands/admin-brands.component').then(m => m.AdminBrandsComponent) },
      { path: 'orders', canActivate: [can('orders')], data: { title: 'Orders', subtitle: 'Track, fulfil and update customer orders' }, loadComponent: () => import('./orders/admin-orders.component').then(m => m.AdminOrdersComponent) },
      { path: 'deliveries', canActivate: [can('orders')], data: { title: 'Deliveries', subtitle: 'Courier partners who carry orders to the door' }, loadComponent: () => import('./deliveries/admin-deliveries.component').then(m => m.AdminDeliveriesComponent) },
      { path: 'messages', canActivate: [can('support')], data: { title: 'Messages', subtitle: 'Live chat with shoppers' }, loadComponent: () => import('./messages/admin-messages.component').then(m => m.AdminMessagesComponent) },
      { path: 'feedback', canActivate: [can('support')], data: { title: 'Feedback', subtitle: 'Questions, reviews and restock requests from shoppers' }, loadComponent: () => import('./feedback/admin-feedback.component').then(m => m.AdminFeedbackComponent) },
      { path: 'coupons', canActivate: [can('marketing')], data: { title: 'Coupons', subtitle: 'Discount codes and promotions' }, loadComponent: () => import('./coupons/admin-coupons.component').then(m => m.AdminCouponsComponent) },
      { path: 'stock', canActivate: [can('products')], data: { title: 'Stock', subtitle: 'What runs low, what changed and what is on its way' }, loadComponent: () => import('./stock/admin-stock.component').then(m => m.AdminStockComponent) },
      { path: 'newsletters', canActivate: [can('marketing')], data: { title: 'Newsletters', subtitle: 'Emails to everyone who signed up for news' }, loadComponent: () => import('./newsletters/admin-newsletters.component').then(m => m.AdminNewslettersComponent) },
      { path: 'reports', canActivate: [can('reports')], data: { title: 'Reports', subtitle: 'Profit, returning customers and coupon results' }, loadComponent: () => import('./reports/admin-reports.component').then(m => m.AdminReportsComponent) },
      { path: 'system', canActivate: [adminOnlyGuard], data: { title: 'Records', subtitle: 'What staff did, and what went wrong' }, loadComponent: () => import('./system/admin-system.component').then(m => m.AdminSystemComponent) },
      { path: 'settings', canActivate: [adminOnlyGuard], data: { title: 'Settings', subtitleKey: 'settings.subtitle', subtitle: 'Currency, language, tax, delivery and register preferences' }, loadComponent: () => import('./settings/admin-settings.component').then(m => m.AdminSettingsComponent) },
      { path: 'users', canActivate: [adminOnlyGuard], data: { title: 'Customers', subtitle: 'Accounts, roles and access' }, loadComponent: () => import('./users/admin-users.component').then(m => m.AdminUsersComponent) }
    ]
  }
];
