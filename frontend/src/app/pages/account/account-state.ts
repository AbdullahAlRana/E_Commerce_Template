import { Injectable, computed, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { AccountProfile, AccountService } from '../../core/services/account.service';
import { AuthService } from '../../core/services/auth.service';

/** The signed-in user's profile, shared by every page in the Account area. */
@Injectable({ providedIn: 'root' })
export class AccountState {
  private api = inject(AccountService);
  readonly profile = signal<AccountProfile | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);
  private request?: Subscription;
  constructor() { inject(AuthService).signedOut$.subscribe(() => this.clear()); }
  readonly isAdmin = computed(() => this.profile()?.roles.includes('Admin') ?? false);
  readonly name = computed(() => { const p = this.profile(); return p ? `${p.firstName} ${p.lastName}`.trim() || p.email : ''; });
  /** Setup steps still open: shown as a dot in the nav and a checklist on the overview. */
  readonly todo = computed(() => {
    const p = this.profile();
    if (!p) return [];
    return [
      { key: 'email', label: 'Verify your email address', done: p.emailConfirmed, link: '/account/profile' },
      { key: 'phone', label: p.phone ? 'Verify your phone number' : 'Add a phone number', done: !!p.phone && p.phoneNumberConfirmed, link: '/account/profile' },
      { key: 'address', label: 'Save a delivery address', done: p.stats.addresses > 0, link: '/account/addresses' },
      { key: 'password', label: 'Set a password', done: p.hasPassword, link: '/account/security' }
    ];
  });
  readonly completion = computed(() => { const t = this.todo(); return t.length ? Math.round(t.filter(x => x.done).length / t.length * 100) : 0; });

  refresh() {
    this.loading.set(true); this.request?.unsubscribe();
    this.request = this.api.get().subscribe({ next: p => { this.profile.set(p); this.failed.set(false); this.loading.set(false); }, error: () => { this.failed.set(!this.profile()); this.loading.set(false); } });
  }
  set(p: AccountProfile) { this.profile.set(p); }
  clear() { this.request?.unsubscribe(); this.profile.set(null); this.failed.set(false); this.loading.set(false); }
}
