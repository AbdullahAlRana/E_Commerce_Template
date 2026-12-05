import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AccountService } from '../../core/services/account.service';
import { AuthService } from '../../core/services/auth.service';
import { IconComponent } from '../admin/ui/icon.component';
import { ToastService } from '../admin/ui/feedback';
import { AccountState } from './account-state';

const E164 = /^\+[1-9]\d{7,14}$/;

@Component({
  selector: 'app-account-profile',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="acct-head"><div><h1>Personal details</h1><p>How we address you and how we reach you about orders.</p></div></header>

    @if (state.profile(); as p) {
      <section class="card section-card">
        <h2>Your name</h2>
        <p class="section-lead">Shown on your orders, receipts and reviews (as first name and initial).</p>
        <form class="form" (ngSubmit)="saveName()" novalidate>
          <div class="field-row">
            <div class="field" [class.invalid]="nameTouched() && !first().trim()">
              <label for="pf-first">First name</label>
              <input id="pf-first" class="input" name="first" autocomplete="given-name" maxlength="60" [ngModel]="first()" (ngModelChange)="first.set($event)" />
              @if (nameTouched() && !first().trim()) { <span class="field-error">Enter your first name.</span> }
            </div>
            <div class="field"><label for="pf-last">Last name</label>
              <input id="pf-last" class="input" name="last" autocomplete="family-name" maxlength="60" [ngModel]="last()" (ngModelChange)="last.set($event)" /></div>
          </div>
          <div class="panel-actions" style="margin-top:var(--s-gap-list)">
            @if (nameDirty()) { <button type="button" class="btn btn-ghost" (click)="resetName()">Cancel</button> }
            <button type="submit" class="btn btn-primary" [disabled]="!nameDirty() || savingName()">@if (savingName()) { <span class="spinner"></span> }Save name</button>
          </div>
        </form>
      </section>

      <section class="card section-card">
        <h2>Phone number</h2>
        <p class="section-lead">Used for delivery updates. Once verified, you can also sign in with a text-message code.</p>
        <div class="field" [class.invalid]="phoneTouched() && phoneError()">
          <label for="pf-phone">Mobile number <span class="optional">With country code</span></label>
          <div class="input-group">
            <input id="pf-phone" class="input" type="tel" name="phone" autocomplete="tel" placeholder="+14155552671" [ngModel]="phone()" (ngModelChange)="setPhone($event)" />
            <button type="button" class="btn btn-primary" (click)="savePhone()" [disabled]="!phoneDirty() || savingPhone()">@if (savingPhone()) { <span class="spinner"></span> }{{ phone().trim() ? 'Save number' : 'Remove number' }}</button>
          </div>
          @if (phoneTouched() && phoneError()) { <span class="field-error">{{ phoneError() }}</span> }
        </div>
        @if (p.phone && !phoneDirty()) {
          <div class="row-split" style="margin-top:var(--s-gap-list)">
            <span><strong>{{ p.phone }}</strong>
              @if (p.phoneNumberConfirmed) { <span class="badge badge-success"><s-icon name="check" [size]="12" />Verified</span> }
              @else { <span class="badge badge-warning">Not verified</span> }</span>
            @if (!p.phoneNumberConfirmed && !codeSent()) { <button type="button" class="btn btn-ghost btn-sm" (click)="sendCode()" [disabled]="sendingCode()">Send verification code</button> }
          </div>
          @if (codeSent() && !p.phoneNumberConfirmed) {
            <div class="inline-verify">
              <input class="input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" [ngModel]="code()" (ngModelChange)="code.set($event)" (keydown.enter)="confirmCode()" aria-label="Verification code" />
              <button type="button" class="btn btn-primary" (click)="confirmCode()" [disabled]="code().length < 4 || verifying()">Verify</button>
              <button type="button" class="btn btn-ghost" (click)="sendCode()" [disabled]="sendingCode()">Resend</button>
            </div>
            <span class="field-hint">We texted a code to {{ p.phone }}. It expires shortly.</span>
          }
        }
      </section>

      <section class="card section-card">
        <h2>Email address</h2>
        <p class="section-lead">Where we send receipts, delivery updates and password resets.</p>
        <div class="row-split">
          <span><strong>{{ p.email }}</strong>
            @if (p.emailConfirmed) { <span class="badge badge-success"><s-icon name="check" [size]="12" />Verified</span> }
            @else { <span class="badge badge-warning">Not verified</span> }</span>
          <span class="page-actions">
            @if (!p.emailConfirmed) { <button type="button" class="btn btn-ghost btn-sm" (click)="resend(p.email)" [disabled]="resending()">Resend verification email</button> }
            @if (!changingEmail()) { <button type="button" class="btn btn-ghost btn-sm" (click)="changingEmail.set(true)"><s-icon name="edit" [size]="14" />Change</button> }
          </span>
        </div>
        @if (changingEmail()) {
          <form class="form panel" (ngSubmit)="changeEmail(p.hasPassword)" novalidate style="margin:var(--s-gap-list) 0 0">
            <div class="field-row">
              <div class="field"><label for="pf-email">New email</label>
                <input id="pf-email" class="input" type="email" name="newEmail" autocomplete="email" [ngModel]="newEmail()" (ngModelChange)="newEmail.set($event)" /></div>
              @if (p.hasPassword) {
                <div class="field"><label for="pf-emailpw">Current password</label>
                  <input id="pf-emailpw" class="input" type="password" name="pw" autocomplete="current-password" [ngModel]="emailPassword()" (ngModelChange)="emailPassword.set($event)" /></div>
              }
            </div>
            <span class="field-hint">We’ll send a link to the new address. Nothing changes until you open it.</span>
            <div class="panel-actions">
              <button type="button" class="btn btn-ghost" (click)="cancelEmail()">Cancel</button>
              <button type="submit" class="btn btn-primary" [disabled]="!validEmail() || sendingEmail()">@if (sendingEmail()) { <span class="spinner"></span> }Send confirmation link</button>
            </div>
          </form>
        }
        @if (emailNotice()) { <div class="notice notice-info" style="margin-top:var(--s-gap-list)"><s-icon name="info" [size]="17" />{{ emailNotice() }}</div> }
      </section>
    } @else {
      <div class="card"><div class="skeleton sk-line w40"></div><div class="skeleton sk-row" style="margin-top:var(--s-gap-list)"></div></div>
    }
  `
})
export class AccountProfileComponent {
  state = inject(AccountState);
  private api = inject(AccountService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);

  first = signal(''); last = signal(''); phone = signal('');
  nameTouched = signal(false); savingName = signal(false);
  phoneTouched = signal(false); savingPhone = signal(false);
  codeSent = signal(false); code = signal(''); sendingCode = signal(false); verifying = signal(false);
  changingEmail = signal(false); newEmail = signal(''); emailPassword = signal(''); sendingEmail = signal(false); emailNotice = signal(''); resending = signal(false);

  nameDirty = computed(() => { const p = this.state.profile(); return !!p && (this.first().trim() !== p.firstName || this.last().trim() !== p.lastName); });
  phoneDirty = computed(() => (this.phone().trim() || null) !== (this.state.profile()?.phone ?? null));
  phoneError = computed(() => this.phone().trim() && !E164.test(this.phone().trim()) ? 'Start with + and your country code, for example +14155552671.' : '');
  validEmail = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.newEmail().trim()));

  constructor() {
    // Fill the form whenever a fresh profile arrives.
    effect(() => { const p = this.state.profile(); if (p) { this.first.set(p.firstName); this.last.set(p.lastName); this.phone.set(p.phone ?? ''); } });
  }

  setPhone(v: string) { this.phone.set((v ?? '').replace(/[\s()-]/g, '')); }
  resetName() { const p = this.state.profile()!; this.first.set(p.firstName); this.last.set(p.lastName); this.nameTouched.set(false); }

  private update(done: (ok: boolean) => void, success: string) {
    const p = this.state.profile()!;
    this.api.update({ firstName: this.first().trim() || p.firstName, lastName: this.last().trim(), phone: this.phone().trim() || null }).subscribe({
      next: updated => { this.state.set(updated); done(true); this.toast.success(success); },
      error: err => { done(false); this.toast.error(err, 'Your details could not be saved.'); }
    });
  }
  saveName() {
    this.nameTouched.set(true);
    if (!this.first().trim()) return;
    this.savingName.set(true);
    this.phone.set(this.state.profile()?.phone ?? '');
    this.update(() => this.savingName.set(false), 'Name updated.');
  }
  savePhone() {
    this.phoneTouched.set(true);
    if (this.phoneError()) return;
    this.savingPhone.set(true);
    this.resetName();
    this.update(ok => { this.savingPhone.set(false); if (ok) { this.codeSent.set(false); this.code.set(''); } }, this.phone().trim() ? 'Phone number saved. Verify it to use it for sign-in.' : 'Phone number removed.');
  }
  sendCode() {
    const phone = this.state.profile()?.phone; if (!phone) return;
    this.sendingCode.set(true);
    this.auth.sendPhoneVerificationCode(phone).subscribe({
      next: r => { this.sendingCode.set(false); this.codeSent.set(true); this.toast.success(r.message || 'Code sent.'); },
      error: err => { this.sendingCode.set(false); this.toast.error(err, 'We couldn’t send a code right now.'); }
    });
  }
  confirmCode() {
    const phone = this.state.profile()?.phone; if (!phone || this.code().length < 4) return;
    this.verifying.set(true);
    this.auth.confirmPhone(phone, this.code().trim()).subscribe({
      next: () => { this.verifying.set(false); this.codeSent.set(false); this.auth.markPhoneVerified(); this.state.refresh(); this.toast.success('Phone number verified.'); },
      error: err => { this.verifying.set(false); this.toast.error(err, 'That code is invalid or has expired.'); }
    });
  }
  changeEmail(hasPassword: boolean) {
    if (!this.validEmail()) return;
    if (hasPassword && !this.emailPassword()) { this.toast.show('Enter your current password to change your email.', 'error'); return; }
    this.sendingEmail.set(true);
    this.api.changeEmail({ newEmail: this.newEmail().trim(), currentPassword: this.emailPassword() || undefined }).subscribe({
      next: r => { this.sendingEmail.set(false); this.emailNotice.set(r.message); this.cancelEmail(); },
      error: err => { this.sendingEmail.set(false); this.toast.error(err, 'We couldn’t start the email change.'); }
    });
  }
  cancelEmail() { this.changingEmail.set(false); this.newEmail.set(''); this.emailPassword.set(''); }
  resend(email: string) {
    this.resending.set(true);
    this.auth.resendConfirmation(email, '/account').subscribe({
      next: () => { this.resending.set(false); this.toast.success(`Verification email sent to ${email}.`); },
      error: err => { this.resending.set(false); this.toast.error(err); }
    });
  }
}
