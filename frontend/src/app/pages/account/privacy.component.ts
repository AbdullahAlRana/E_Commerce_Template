import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AccountService } from '../../core/services/account.service';
import { AuthService } from '../../core/services/auth.service';
import { IconComponent } from '../admin/ui/icon.component';
import { ToastService } from '../admin/ui/feedback';
import { AccountState } from './account-state';

@Component({
  selector: 'app-account-privacy',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="acct-head"><div><h1>Privacy &amp; data</h1><p>See what we keep about you, take a copy, or close your account.</p></div></header>

    <section class="card section-card">
      <h2>What we store</h2>
      <p class="section-lead">Only what we need to run your account and deliver your orders.</p>
      <div class="row-split"><span><strong>Profile</strong><span class="sub">Name, email, phone number and how you sign in.</span></span></div>
      <div class="row-split"><span><strong>Orders</strong><span class="sub">What you bought, delivery address and payment method (never your card number).</span></span></div>
      <div class="row-split"><span><strong>Saved items</strong><span class="sub">Your addresses, wishlist, bag and reviews.</span></span></div>
    </section>

    <section class="card section-card">
      <h2>Reminders</h2>
      <label class="toggle-row"><span><strong>Remind me about my bag</strong><small>One message when you leave something in it.</small></span><button type="button" class="switch" role="switch" [attr.aria-checked]="!!state.profile()?.bagReminders" aria-label="Remind me about my bag" (click)="setReminders()"><span class="switch-knob"></span></button></label>
    </section>

    <section class="card section-card">
      <h2>Download your data</h2>
      <p class="section-lead">A JSON file with your profile, addresses, orders, reviews and wishlist.</p>
      <button type="button" class="btn btn-ghost" (click)="download()" [disabled]="downloading()">@if (downloading()) { <span class="spinner dark"></span>Preparing… } @else { <s-icon name="arrowDown" [size]="15" />Download my data }</button>
    </section>

    <section class="card section-card danger-zone">
      <h2>Delete account</h2>
      <p class="section-lead">This removes your personal details, saved addresses, wishlist and bag, and signs you out everywhere. Past orders stay in the store’s records without your name. This can’t be undone.</p>
      @if (!deleting()) {
        <button type="button" class="btn btn-ghost danger" (click)="deleting.set(true)"><s-icon name="trash" [size]="15" />Delete my account</button>
      } @else {
        <form class="form panel" (ngSubmit)="remove()" novalidate style="margin:0">
          @if (state.profile()?.hasPassword) {
            <div class="field"><label for="pv-pw">Current password</label>
              <input id="pv-pw" class="input" type="password" name="pw" autocomplete="current-password" [ngModel]="password()" (ngModelChange)="password.set($event)" /></div>
          }
          <div class="field" style="margin-top:var(--s-gap-list)"><label for="pv-confirm">Type <span class="mono">DELETE</span> to confirm</label>
            <input id="pv-confirm" class="input mono" name="confirm" autocomplete="off" [ngModel]="typed()" (ngModelChange)="typed.set($event)" /></div>
          <div class="panel-actions">
            <button type="button" class="btn btn-ghost" (click)="cancel()">Keep my account</button>
            <button type="submit" class="btn btn-danger" [disabled]="typed() !== 'DELETE' || (state.profile()?.hasPassword && !password()) || working()">@if (working()) { <span class="spinner"></span> }Permanently delete</button>
          </div>
        </form>
      }
    </section>
  `
})
export class AccountPrivacyComponent {
  state = inject(AccountState);
  private api = inject(AccountService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private router = inject(Router);
  downloading = signal(false); deleting = signal(false); working = signal(false); password = signal(''); typed = signal('');

  download() {
    this.downloading.set(true);
    this.api.export().subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = `everyday-account-${new Date().toISOString().slice(0, 10)}.json`; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.downloading.set(false); this.toast.success('Your data was downloaded.');
      },
      error: err => { this.downloading.set(false); this.toast.error(err, 'We couldn’t prepare your data.'); }
    });
  }
  setReminders() {
    const p = this.state.profile(); if (!p) return;
    this.state.set({ ...p, bagReminders: !p.bagReminders });
    this.api.setBagReminders(!p.bagReminders).subscribe({ next: () => this.toast.success('Saved.'), error: e => { this.state.set(p); this.toast.error(e); } });
  }
  cancel() { this.deleting.set(false); this.password.set(''); this.typed.set(''); }
  remove() {
    if (this.typed() !== 'DELETE') return;
    this.working.set(true);
    this.api.delete({ currentPassword: this.password() || undefined, confirmation: this.typed() }).subscribe({
      next: () => { this.state.clear(); this.auth.clearSession(); this.router.navigate(['/'], { queryParams: { goodbye: 1 } }); },
      error: err => { this.working.set(false); this.toast.error(err, 'Your account could not be deleted.'); }
    });
  }
}
