import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AccountService } from '../../core/services/account.service';
import { AuthService } from '../../core/services/auth.service';
import { IconComponent } from '../admin/ui/icon.component';
import { ConfirmService, ToastService } from '../admin/ui/feedback';
import { TwoStepComponent } from './two-step.component';
import { AccountState } from './account-state';

/** Mirrors the API's password policy (DependencyInjection.cs). */
const RULES = [
  { key: 'len', label: 'At least 10 characters', test: (v: string) => v.length >= 10 },
  { key: 'upper', label: 'An uppercase letter', test: (v: string) => /[A-Z]/.test(v) },
  { key: 'lower', label: 'A lowercase letter', test: (v: string) => /[a-z]/.test(v) },
  { key: 'digit', label: 'A number', test: (v: string) => /\d/.test(v) },
  { key: 'symbol', label: 'A symbol, like ! or #', test: (v: string) => /[^A-Za-z0-9]/.test(v) }
];

@Component({
  selector: 'app-account-security',
  standalone: true,
  imports: [TwoStepComponent, DatePipe, FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="acct-head"><div><h1>Sign-in &amp; security</h1><p>Keep your account safe and control where you’re signed in.</p></div></header>

    @if (state.profile(); as p) {
      <section class="card section-card">
        <h2>{{ p.hasPassword ? 'Change password' : 'Set a password' }}</h2>
        <p class="section-lead">{{ p.hasPassword ? 'Changing your password signs you out on every other device.' : 'You sign in with ' + (p.externalLogins.join(' or ') || 'a code') + '. Add a password to sign in with your email too.' }}</p>
        <form class="form" (ngSubmit)="changePassword(p.hasPassword)" novalidate>
          @if (p.hasPassword) {
            <div class="field">
              <label for="sc-current">Current password</label>
              <div class="pw-field"><input id="sc-current" class="input" [type]="show() ? 'text' : 'password'" name="current" autocomplete="current-password" [ngModel]="current()" (ngModelChange)="current.set($event)" />
                <button type="button" class="icon-btn" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide passwords' : 'Show passwords'"><s-icon [name]="show() ? 'ban' : 'eye'" [size]="16" /></button></div>
            </div>
          }
          <div class="field-row" style="margin-top:var(--s-gap-list)">
            <div class="field">
              <label for="sc-new">New password</label>
              <div class="pw-field"><input id="sc-new" class="input" [type]="show() ? 'text' : 'password'" name="new" autocomplete="new-password" [ngModel]="next()" (ngModelChange)="next.set($event)" />
                @if (!p.hasPassword) { <button type="button" class="icon-btn" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Hide passwords' : 'Show passwords'"><s-icon [name]="show() ? 'ban' : 'eye'" [size]="16" /></button> }</div>
              <div class="meter" [class]="'meter s' + strength()"><i></i><i></i><i></i><i></i></div>
              <span class="field-hint">{{ strengthLabel() }}</span>
            </div>
            <div class="field" [class.invalid]="confirmPw() && confirmPw() !== next()">
              <label for="sc-confirm">Confirm new password</label>
              <input id="sc-confirm" class="input" [type]="show() ? 'text' : 'password'" name="confirm" autocomplete="new-password" [ngModel]="confirmPw()" (ngModelChange)="confirmPw.set($event)" />
              @if (confirmPw() && confirmPw() !== next()) { <span class="field-error">Passwords don’t match.</span> }
            </div>
          </div>
          <ul class="rules">@for (r of rules(); track r.key) { <li [class.ok]="r.ok"><s-icon [name]="r.ok ? 'check' : 'close'" [size]="12" [stroke]="2.4" />{{ r.label }}</li> }</ul>
          <div class="panel-actions"><button type="submit" class="btn btn-primary" [disabled]="!canSubmit(p.hasPassword) || saving()">@if (saving()) { <span class="spinner"></span> }{{ p.hasPassword ? 'Update password' : 'Set password' }}</button></div>
        </form>
      </section>

      <app-two-step [hasPassword]="p.hasPassword" />

      <section class="card section-card">
        <h2>Ways to sign in</h2>
        <p class="section-lead">Methods connected to your account.</p>
        <div class="row-split"><span><strong>Email and password</strong><span class="sub">{{ p.email }}</span></span>
          <span class="badge" [class.badge-success]="p.hasPassword" [class.badge-neutral]="!p.hasPassword">{{ p.hasPassword ? 'On' : 'No password set' }}</span></div>
        <div class="row-split"><span><strong>Text-message code</strong><span class="sub">{{ p.phone || 'No phone number on file' }}</span></span>
          <span class="badge" [class.badge-success]="p.phoneNumberConfirmed" [class.badge-neutral]="!p.phoneNumberConfirmed">{{ p.phoneNumberConfirmed ? 'On' : 'Verify your phone to turn on' }}</span></div>
        @for (l of p.externalLogins; track l) {
          <div class="row-split"><span><strong>{{ l }}</strong><span class="sub">Social sign-in</span></span><span class="badge badge-success">Connected</span></div>
        }
      </section>

      <section class="card section-card">
        <h2>Where you’re signed in</h2>
        <p class="section-lead">Lost a device, or signed in on a shared computer? End every other session and stay signed in here.</p>
        <div class="row-split">
          <span><strong>This device</strong><span class="sub">Signed in now · account created {{ p.createdAt | date:'MMM d, y' }}</span></span>
          <span class="page-actions">
            <button type="button" class="btn btn-ghost" (click)="signOutOthers()" [disabled]="signingOut()"><s-icon name="logout" [size]="15" />Sign out other devices</button>
            <button type="button" class="btn btn-ghost danger" (click)="signOutHere()">Sign out here</button>
          </span>
        </div>
      </section>
    }
  `
})
export class AccountSecurityComponent {
  state = inject(AccountState);
  private api = inject(AccountService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  current = signal(''); next = signal(''); confirmPw = signal(''); show = signal(false); saving = signal(false); signingOut = signal(false);

  rules = computed(() => RULES.map(r => ({ ...r, ok: r.test(this.next()) })));
  strength = computed(() => { const v = this.next(); if (!v) return 0; const passed = this.rules().filter(r => r.ok).length; return passed <= 2 ? 1 : passed === 3 ? 2 : passed === 4 ? 3 : v.length >= 14 ? 4 : 3; });
  strengthLabel = computed(() => ['Use a mix of letters, numbers and symbols.', 'Weak', 'Fair', 'Good', 'Strong'][this.strength()]);
  canSubmit(hasPassword: boolean) { return this.rules().every(r => r.ok) && this.next() === this.confirmPw() && (!hasPassword || !!this.current()); }

  changePassword(hasPassword: boolean) {
    if (!this.canSubmit(hasPassword)) return;
    this.saving.set(true);
    this.api.changePassword({ currentPassword: this.current() || undefined, newPassword: this.next() }).subscribe({
      next: () => { this.saving.set(false); this.current.set(''); this.next.set(''); this.confirmPw.set(''); this.state.refresh(); this.toast.success(hasPassword ? 'Password updated. Other devices were signed out.' : 'Password set. You can now sign in with your email.'); },
      error: err => { this.saving.set(false); this.toast.error(err, 'Your password could not be changed.'); }
    });
  }

  async signOutOthers() {
    if (!await this.confirm.ask({ title: 'Sign out other devices?', message: 'Every other browser and device will need to sign in again. You stay signed in here.', confirmLabel: 'Sign out others' })) return;
    this.signingOut.set(true);
    this.api.signOutOthers().subscribe({
      next: () => { this.signingOut.set(false); this.toast.success('Signed out of all other devices.'); },
      error: err => { this.signingOut.set(false); this.toast.error(err); }
    });
  }
  async signOutHere() {
    if (!await this.confirm.ask({ title: 'Sign out?', message: 'You’ll need to sign in again to see your account.', confirmLabel: 'Sign out' })) return;
    this.state.clear(); this.auth.logout();
  }
}
