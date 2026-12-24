import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, ViewEncapsulation, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { BreadcrumbsComponent } from '../../shared/breadcrumbs.component';
import { Crumb } from '../../shared/seo.service';
import { AuthService } from '../../core/services/auth.service';
import { IconComponent } from '../admin/ui/icon.component';
import { ConfirmDialogComponent, ConfirmService, ToastsComponent } from '../admin/ui/feedback';
import { initials } from '../admin/ui/labels';
import { AccountState } from './account-state';
import { LiveService } from '../../core/services/live.service';

@Component({
  selector: 'app-account',
  standalone: true,
  imports: [DatePipe, RouterLink, RouterLinkActive, RouterOutlet, IconComponent, ToastsComponent, ConfirmDialogComponent, BreadcrumbsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Same design system as the Studio, embedded in the storefront page.
  styleUrls: ['../admin/studio.css', './account.css'],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="studio studio-embedded" data-theme="light">
      <app-breadcrumbs [items]="crumbs()" />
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
            @if (auth.isStaff) {
              <span class="acct-nav-title">Store team</span>
              <a [routerLink]="auth.staffHome"><s-icon name="store" />Open Studio</a>
              @if (auth.can('pos')) { <a routerLink="/pos"><s-icon name="drawer" />Open register</a> }
            }
            <button type="button" class="danger" (click)="signOut()"><s-icon name="logout" />Sign out</button>
          </nav>
        </aside>
        <div class="acct-main">
          @if (state.failed()) { <div class="notice notice-warning" role="alert"><s-icon name="alert" [size]="17" />We couldn’t load your account details.<button type="button" class="btn btn-sm btn-ghost" (click)="state.refresh()" [disabled]="state.loading()">Try again</button></div> }
          <router-outlet /></div>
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

  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  crumbs = signal<Crumb[]>([]);

  private live = inject(LiveService);
  ngOnInit() {
    this.state.refresh();
    this.live.order$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.state.refresh());
    this.setCrumbs();
    this.router.events.pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.setCrumbs());
  }
  private setCrumbs() {
    let r = this.route; while (r.firstChild) r = r.firstChild;
    const extra = (r.snapshot.data['crumbs'] as Crumb[] | undefined) ?? [];
    this.crumbs.set(extra.length ? [{ label: 'Account', link: '/account' }, ...extra] : [{ label: 'Account' }]);
    // On phones the menu is one scrolling row: keep the current page's tab in view.
    if (typeof window !== 'undefined') setTimeout(() => {
      const nav = document.querySelector<HTMLElement>('.acct-nav'), on = nav?.querySelector<HTMLElement>('a.active');
      if (nav && on && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
    });
  }

  async signOut() {
    if (!await this.confirm.ask({ title: 'Sign out?', message: 'You’ll need to sign in again to see your orders and saved details.', confirmLabel: 'Sign out' })) return;
    this.state.clear();
    this.auth.logout();
  }
}
