import { ChangeDetectionStrategy, Component, OnInit, ViewEncapsulation, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { IconComponent } from '../admin/ui/icon.component';
import { ConfirmDialogComponent, ConfirmService, ToastsComponent } from '../admin/ui/feedback';
import { initials } from '../admin/ui/labels';
import { AccountState } from './account-state';

@Component({
  selector: 'app-account',
  standalone: true,
  imports: [DatePipe, RouterLink, RouterLinkActive, RouterOutlet, IconComponent, ToastsComponent, ConfirmDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Same design system as the Studio, embedded in the storefront page.
  styleUrls: ['../admin/studio.css', './account.css'],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="studio studio-embedded" data-theme="light">
      <div class="acct">
        <aside class="acct-side">
          <div class="card acct-id">
            <span class="avatar" [class.avatar-admin]="state.isAdmin()">{{ initials(state.name() || auth.user()?.firstName) }}</span>
            <span>
              <strong>{{ state.name() || auth.user()?.firstName }}</strong>
              <span class="sub">{{ state.profile()?.email ?? auth.user()?.email }}</span>
              @if (state.profile(); as p) { <span class="sub">Member since {{ p.createdAt | date:'MMM y' }}</span> }
            </span>
          </div>
          <nav class="card acct-nav" aria-label="Account">
            <span class="acct-nav-title">Account</span>
            <a routerLink="/account" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }"><s-icon name="dashboard" />Overview
              @if (openTodos() > 0) { <span class="nav-dot" [attr.aria-label]="openTodos() + ' setup steps left'"></span> }</a>
            <a routerLink="/account/orders" routerLinkActive="active"><s-icon name="receipt" />Orders
              @if (state.profile()?.stats?.openOrders) { <span class="nav-count">{{ state.profile()!.stats.openOrders }}</span> }</a>
            <a routerLink="/account/wishlist" routerLinkActive="active"><s-icon name="star" />Wishlist
              @if (state.profile()?.stats?.wishlistItems) { <span class="nav-count">{{ state.profile()!.stats.wishlistItems }}</span> }</a>
            <a routerLink="/account/addresses" routerLinkActive="active"><s-icon name="truck" />Addresses</a>
            <span class="acct-nav-title">Settings</span>
            <a routerLink="/account/profile" routerLinkActive="active"><s-icon name="users" />Personal details</a>
            <a routerLink="/account/security" routerLinkActive="active"><s-icon name="shield" />Sign-in &amp; security</a>
            <a routerLink="/account/privacy" routerLinkActive="active"><s-icon name="eye" />Privacy &amp; data</a>
            @if (state.isAdmin()) {
              <span class="acct-nav-title">Store admin</span>
              <a routerLink="/account/admin" routerLinkActive="active"><s-icon name="sparkle" />Admin tools</a>
              <a routerLink="/admin"><s-icon name="store" />Open Studio</a>
            }
            <button type="button" class="danger" (click)="signOut()"><s-icon name="logout" />Sign out</button>
          </nav>
        </aside>
        <div class="acct-main"><router-outlet /></div>
      </div>
      <studio-toasts />
      <studio-confirm />
    </div>`
})
export class AccountComponent implements OnInit {
  auth = inject(AuthService);
  state = inject(AccountState);
  private confirm = inject(ConfirmService);
  initials = initials;
  openTodos = () => this.state.todo().filter(t => !t.done).length;

  ngOnInit() { this.state.refresh(); }

  async signOut() {
    if (!await this.confirm.ask({ title: 'Sign out?', message: 'You’ll need to sign in again to see your orders and saved details.', confirmLabel: 'Sign out' })) return;
    this.state.clear();
    this.auth.logout();
  }
}
