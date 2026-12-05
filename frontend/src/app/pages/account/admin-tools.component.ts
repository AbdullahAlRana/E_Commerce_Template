import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { DashboardService } from '../../core/services/dashboard.service';
import { UserService } from '../../core/services/user.service';
import { IconComponent } from '../admin/ui/icon.component';
import { ToastService } from '../admin/ui/feedback';
import { initials } from '../admin/ui/labels';
import { AccountState } from './account-state';

interface TeamMember { id: string; email: string; firstName: string; lastName: string; isActive: boolean; createdAt: string; roles: string[]; }

/** Extra account tools for store administrators. */
@Component({
  selector: 'app-account-admin-tools',
  standalone: true,
  imports: [CurrencyPipe, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="acct-head"><div><h1>Admin tools</h1><p>A quick look at the store, shortcuts into the Studio and who else can manage it.</p></div>
      <a routerLink="/admin" class="btn btn-primary"><s-icon name="store" [size]="16" />Open Studio</a></header>

    <div class="kpi-grid compact">
      @if (stats(); as s) {
        <a class="card kpi" routerLink="/admin/orders" [queryParams]="{ status: 0 }"><div class="kpi-top"><span class="kpi-label">Waiting to confirm</span><span class="kpi-icon"><s-icon name="receipt" [size]="16" /></span></div>
          <div class="kpi-value">{{ s.pendingOrders }}</div><span class="sub">{{ s.pendingOrders ? 'Pending orders' : 'All caught up' }}</span></a>
        <div class="card kpi"><div class="kpi-top"><span class="kpi-label">Revenue · 30 days</span><span class="kpi-icon"><s-icon name="dollar" [size]="16" /></span></div>
          <div class="kpi-value">{{ s.revenue30 | currency:'USD':'symbol':'1.0-0' }}</div><span class="sub">{{ s.orders30 }} orders</span></div>
        <a class="card kpi" routerLink="/admin/products" [queryParams]="{ stock: 'low' }"><div class="kpi-top"><span class="kpi-label">Low stock</span><span class="kpi-icon"><s-icon name="box" [size]="16" /></span></div>
          <div class="kpi-value">{{ s.lowStock }}</div><span class="sub">5 or fewer left</span></a>
        <a class="card kpi" routerLink="/admin/users"><div class="kpi-top"><span class="kpi-label">New customers</span><span class="kpi-icon"><s-icon name="users" [size]="16" /></span></div>
          <div class="kpi-value">{{ s.newCustomers30 }}</div><span class="sub">Last 30 days</span></a>
      } @else {
        @for (i of [1,2,3,4]; track i) { <div class="card kpi"><div class="skeleton sk-line w40"></div><div class="skeleton sk-big"></div></div> }
      }
    </div>

    <section class="card section-card">
      <h2>Shortcuts</h2>
      <p class="section-lead">Jump straight to common jobs. In the Studio, press Ctrl K to find anything.</p>
      <div class="quick-grid">
        <a class="quick" routerLink="/admin/products" [queryParams]="{ new: 1 }"><span class="kpi-icon"><s-icon name="plus" [size]="16" /></span><strong>Add a product</strong><span>Photos, price and stock</span></a>
        <a class="quick" routerLink="/admin/orders" [queryParams]="{ status: 0 }"><span class="kpi-icon"><s-icon name="truck" [size]="16" /></span><strong>Fulfil orders</strong><span>Confirm, ship, deliver</span></a>
        <a class="quick" routerLink="/admin/coupons" [queryParams]="{ new: 1 }"><span class="kpi-icon"><s-icon name="ticket" [size]="16" /></span><strong>Create a coupon</strong><span>Run a promotion</span></a>
        <a class="quick" routerLink="/admin/users"><span class="kpi-icon"><s-icon name="users" [size]="16" /></span><strong>Help a customer</strong><span>Reset access, update details</span></a>
        <a class="quick" routerLink="/admin/categories"><span class="kpi-icon"><s-icon name="folder" [size]="16" /></span><strong>Organise catalog</strong><span>Categories and brands</span></a>
        <a class="quick" routerLink="/admin"><span class="kpi-icon"><s-icon name="dashboard" [size]="16" /></span><strong>Full dashboard</strong><span>Trends and top sellers</span></a>
      </div>
    </section>

    <div class="grid-2-1" style="margin-bottom:0">
      <section class="card section-card">
        <div class="card-head"><div><h2>Admin team</h2><p class="muted">People who can open the Studio</p></div><a routerLink="/admin/users" class="link">Manage <s-icon name="chevronRight" [size]="14" /></a></div>
        <ul class="mini-list">
          @for (m of team(); track m.id) {
            <li>
              <span class="avatar avatar-sm avatar-admin">{{ initials(m.firstName + ' ' + m.lastName) }}</span>
              <span class="mini-main"><strong>{{ m.firstName }} {{ m.lastName }}@if (m.id === state.profile()?.id) { <span class="badge badge-neutral you">You</span> }</strong><span class="sub">{{ m.email }}</span></span>
              <span class="badge badge-dot" [class.badge-success]="m.isActive" [class.badge-danger]="!m.isActive">{{ m.isActive ? 'Active' : 'Off' }}</span>
            </li>
          } @empty { <li class="mini-empty">Loading the team…</li> }
        </ul>
      </section>
      <section class="card section-card">
        <h2>Your admin access</h2>
        <p class="section-lead">Admins can change products, prices, orders, coupons and other people’s accounts.</p>
        <ul class="checklist">
          <li [class.done]="state.profile()?.hasPassword"><span class="tick"><s-icon name="check" [size]="13" [stroke]="2.6" /></span><span class="check-text">Use a strong password</span>@if (!state.profile()?.hasPassword) { <a routerLink="/account/security" class="link">Set</a> }</li>
          <li [class.done]="state.profile()?.emailConfirmed"><span class="tick"><s-icon name="check" [size]="13" [stroke]="2.6" /></span><span class="check-text">Verify your email for recovery</span>@if (!state.profile()?.emailConfirmed) { <a routerLink="/account/profile" class="link">Verify</a> }</li>
          <li [class.done]="team().length > 1"><span class="tick"><s-icon name="check" [size]="13" [stroke]="2.6" /></span><span class="check-text">Have a second admin as backup</span>@if (team().length <= 1) { <a routerLink="/admin/users" class="link">Add</a> }</li>
        </ul>
        <p class="sub" style="margin-top:12px">If you think someone else used your account, change your password: it signs out every other device.</p>
      </section>
    </div>
  `
})
export class AccountAdminToolsComponent implements OnInit {
  state = inject(AccountState);
  private dashboard = inject(DashboardService);
  private users = inject(UserService);
  private toast = inject(ToastService);
  stats = signal<{ pendingOrders: number; revenue30: number; orders30: number; lowStock: number; newCustomers30: number } | null>(null);
  team = signal<TeamMember[]>([]);
  initials = initials;

  ngOnInit() {
    this.dashboard.get().subscribe({ next: s => this.stats.set(s), error: err => this.toast.error(err, 'Store stats could not be loaded.') });
    this.users.getAll({ pageSize: 100 }).subscribe({ next: (r: { items: TeamMember[] }) => this.team.set(r.items.filter(u => u.roles.includes('Admin'))), error: () => undefined });
  }
}
