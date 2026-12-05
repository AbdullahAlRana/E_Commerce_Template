import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AccountService } from '../../core/services/account.service';
import { AuthService } from '../../core/services/auth.service';

/** Landing page for the "confirm your new email" link. */
@Component({
  selector: 'app-confirm-email',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-wrap"><section class="auth-card surface">
      <span class="eyebrow">Email change</span>
      @if (state() === 'working') { <h1>Confirming…</h1><p class="auth-intro">One moment while we update your email address.</p> }
      @if (state() === 'done') { <h1>All set.</h1><p class="auth-intro">{{ message() }}</p><a routerLink="/login" [queryParams]="{ returnUrl: '/account/profile' }" class="button-primary full-button">Sign in</a> }
      @if (state() === 'failed') { <h1>That link didn’t work.</h1><p class="auth-intro">{{ message() }}</p><a routerLink="/account/profile" class="button-secondary full-button">Back to your details</a> }
    </section></div>`
})
export class ConfirmEmailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private api = inject(AccountService);
  private auth = inject(AuthService);
  state = signal<'working' | 'done' | 'failed'>('working');
  message = signal('');

  ngOnInit() {
    const q = this.route.snapshot.queryParamMap;
    const userId = q.get('userId'), newEmail = q.get('email'), token = q.get('token');
    if (!userId || !newEmail || !token) { this.state.set('failed'); this.message.set('The link is incomplete. Open it straight from the email.'); return; }
    this.api.confirmEmailChange({ userId, newEmail, token }).subscribe({
      // The change ends existing sessions, so sign out locally too.
      next: r => { this.auth.clearSession(); this.message.set(r.message); this.state.set('done'); },
      error: e => { this.message.set(e?.error?.message || 'It may have expired. Request a new one from your account.'); this.state.set('failed'); }
    });
  }
}
