import { ChangeDetectionStrategy, Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { UserService } from '../../../core/services/user.service';
import { StoreSettingsService } from '../../../core/services/store-settings.service';
import { StudioService } from '../../../core/services/studio.service';
import { AuthService, Permission, STANDARD_PERMISSIONS } from '../../../core/services/auth.service';
import { AccountService, CustomerDetails } from '../../../core/services/account.service';
import { IconComponent } from '../ui/icon.component';
import { DrawerComponent } from '../ui/drawer.component';
import { PaginationComponent } from '../ui/pagination.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { debounce, initials, orderStatus } from '../ui/labels';

interface StudioUser { id: string; email: string; firstName: string; lastName: string; phone?: string; roles: string[]; isActive: boolean; createdAt: string; permissions?: string[]; twoFactorEnabled?: boolean; }

const PERMISSIONS: { value: Permission; label: string; hint: string }[] = [
  { value: 'orders', label: 'Orders', hint: 'Orders, returns and deliveries' }, { value: 'products', label: 'Products', hint: 'Catalog, stock and suppliers' }, { value: 'support', label: 'Customer messages', hint: 'Chat, questions and reviews' },
  { value: 'pos', label: 'Point of sale', hint: 'Sell in the store' }, { value: 'marketing', label: 'Marketing', hint: 'Coupons and newsletters' }, { value: 'reports', label: 'Reports', hint: 'Dashboard, sales and profit' }
];

@Component({
  selector: 'app-admin-users',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule, RouterLink, IconComponent, DrawerComponent, PaginationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-users.component.html'
})
export class AdminUsersComponent implements OnInit {
  private svc = inject(UserService);
  private accounts = inject(AccountService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private auth = inject(AuthService);
  /** Store currency from Studio → Settings. */
  readonly currencyCode = inject(StoreSettingsService).currency;

  items = signal<StudioUser[]>([]);
  total = signal(0);
  loading = signal(true);
  search = signal('');
  role = signal<'' | 'Admin' | 'Employee' | 'Customer'>('');
  status = signal<'' | 'active' | 'inactive'>('');
  page = signal(1);
  pageSize = signal(20);
  menuFor = signal<string | null>(null);
  busy = signal<string | null>(null);
  meId = this.auth.user()?.id;
  initials = initials;
  orderStatus = orderStatus;

  // customer panel
  openId = signal<string | null>(null);
  details = signal<CustomerDetails | null>(null);
  editing = signal(false);
  edit = signal({ firstName: '', lastName: '', phone: '' });
  savingEdit = signal(false);
  action = signal<string | null>(null);

  /** Role and status are filtered on the current page (the API pages and searches). */
  visible = computed(() => this.items().filter(u =>
    (!this.role() || (this.role() === 'Customer' ? u.roles.includes('Customer') && !u.roles.includes('Admin') && !u.roles.includes('Employee') : u.roles.includes(this.role()!))) &&
    (!this.status() || (this.status() === 'active') === u.isActive)));

  private searchLater = debounce(() => { this.page.set(1); this.load(); }, 300);

  ngOnInit() { this.load(); }
  load() {
    this.loading.set(true);
    this.svc.getAll({ page: this.page(), pageSize: this.pageSize(), search: this.search().trim() }).subscribe({
      next: (r: { items: StudioUser[]; totalCount: number }) => { this.items.set(r.items); this.total.set(r.totalCount); this.loading.set(false); },
      error: err => { this.loading.set(false); this.toast.error(err, 'Customers could not be loaded.'); }
    });
  }
  onSearch(v: string) { this.search.set(v); this.searchLater(); }
  goTo(p: number) { this.page.set(p); this.load(); }
  setPageSize(s: number) { this.pageSize.set(s); this.page.set(1); this.load(); }
  name(u: { firstName: string; lastName: string; email: string }) { return `${u.firstName} ${u.lastName}`.trim() || u.email; }
  isAdmin(u: { roles: string[] }) { return u.roles.includes('Admin'); }
  isEmployee(u: { roles: string[] }) { return u.roles.includes('Employee'); }

  toggleMenu(id: string, e: Event) { e.stopPropagation(); this.menuFor.set(this.menuFor() === id ? null : id); }
  @HostListener('document:click') closeMenus() { this.menuFor.set(null); }

  // ---- customer panel
  open(u: StudioUser) {
    this.openId.set(u.id); this.details.set(null); this.editing.set(false);
    this.loadDetails(u.id);
  }
  private loadDetails(id: string) {
    this.accounts.customer(id).subscribe({
      next: d => { if (this.openId() === id) this.details.set(d); },
      error: err => { this.toast.error(err, 'Customer details could not be loaded.'); this.openId.set(null); }
    });
  }
  close() { this.openId.set(null); }
  startEdit() { const p = this.details()!.profile; this.edit.set({ firstName: p.firstName, lastName: p.lastName, phone: p.phone ?? '' }); this.editing.set(true); }
  saveEdit() {
    const id = this.openId(); const e = this.edit();
    if (!id || !e.firstName.trim()) { this.toast.show('A first name is required.', 'error'); return; }
    this.savingEdit.set(true);
    this.accounts.updateCustomer(id, { firstName: e.firstName.trim(), lastName: e.lastName.trim(), phone: e.phone.trim() || null }).subscribe({
      next: p => {
        this.savingEdit.set(false); this.editing.set(false);
        this.details.update(d => d ? { ...d, profile: p } : d);
        this.patch(id, { firstName: p.firstName, lastName: p.lastName, phone: p.phone ?? undefined });
        this.toast.success('Customer details saved.');
      },
      error: err => { this.savingEdit.set(false); this.toast.error(err, 'The details could not be saved.'); }
    });
  }

  async run(kind: 'reset' | 'verify' | 'signout' | 'unlock') {
    const d = this.details(); if (!d) return;
    const p = d.profile, who = this.name(p);
    if (kind === 'signout' && !await this.confirm.ask({ title: `Sign ${who} out everywhere?`, message: 'Every device they’re signed in on will need to sign in again. Use this if their account may be compromised.', confirmLabel: 'Sign out everywhere', danger: true })) return;
    if (kind === 'reset' && !await this.confirm.ask({ title: 'Send a password reset link?', message: `We’ll email ${p.email} a link to choose a new password. Their current password keeps working until they do.`, confirmLabel: 'Send link' })) return;
    this.action.set(kind);
    const call: Observable<unknown> = kind === 'reset' ? this.accounts.sendPasswordReset(p.id) : kind === 'verify' ? this.accounts.verifyEmail(p.id) : kind === 'signout' ? this.accounts.signOutCustomer(p.id) : this.accounts.unlock(p.id);
    const done = { reset: `Reset link sent to ${p.email}.`, verify: 'Email marked as verified.', signout: `${who} was signed out everywhere.`, unlock: 'Account unlocked.' }[kind];
    call.subscribe({
      next: () => { this.action.set(null); this.toast.success(done); if (kind === 'verify' || kind === 'unlock') this.loadDetails(p.id); },
      error: err => { this.action.set(null); this.toast.error(err); }
    });
  }

  async setActive(u: StudioUser | { id: string; firstName: string; lastName: string; email: string; roles: string[]; isActive: boolean }, active: boolean) {
    this.menuFor.set(null);
    if (!active && !await this.confirm.ask({ title: `Deactivate ${this.name(u)}?`, message: 'They’re signed out right away and can’t sign in until you reactivate the account. Their orders are kept.', confirmLabel: 'Deactivate', danger: true })) return;
    this.busy.set(u.id);
    this.svc.setActive(u.id, active).subscribe({
      next: () => { this.patch(u.id, { isActive: active }); this.patchDetails(u.id, { isActive: active }); this.busy.set(null); this.toast.success(`${this.name(u)} ${active ? 'reactivated' : 'deactivated'}.`); },
      error: err => { this.busy.set(null); this.toast.error(err); }
    });
  }

  async setAdmin(u: { id: string; firstName: string; lastName: string; email: string; roles: string[] }, admin: boolean) {
    this.menuFor.set(null);
    const ok = await this.confirm.ask(admin
      ? { title: `Make ${this.name(u)} an admin?`, message: 'Admins can open the Studio and change products, orders, coupons and other accounts.', confirmLabel: 'Grant admin access' }
      : { title: `Remove admin access for ${this.name(u)}?`, message: 'They’ll keep their customer account but lose access to the Studio.', confirmLabel: 'Remove access', danger: true });
    if (!ok) return;
    this.busy.set(u.id);
    (admin ? this.svc.assignRole(u.id, 'Admin') : this.svc.removeRole(u.id, 'Admin')).subscribe({
      next: () => {
        const roles = admin ? [...new Set([...u.roles, 'Admin'])] : u.roles.filter(r => r !== 'Admin');
        this.patch(u.id, { roles }); this.patchDetails(u.id, { roles });
        this.busy.set(null); this.toast.success(admin ? `${this.name(u)} is now an admin.` : `${this.name(u)} is no longer an admin.`);
      },
      error: err => { this.busy.set(null); this.toast.error(err); }
    });
  }

  async setEmployee(u: { id: string; firstName: string; lastName: string; email: string; roles: string[] }, employee: boolean) {
    this.menuFor.set(null);
    const ok = await this.confirm.ask(employee
      ? { title: `Make ${this.name(u)} an employee?`, message: 'Employees can use the POS, manage products, process orders and answer customers. You choose what they may do in their details.', confirmLabel: 'Grant employee access' }
      : { title: `Remove employee access for ${this.name(u)}?`, message: 'They will lose access to the POS and staff tools.', confirmLabel: 'Remove access', danger: true });
    if (!ok) return;
    this.busy.set(u.id);
    (employee ? this.svc.assignRole(u.id, 'Employee') : this.svc.removeRole(u.id, 'Employee')).subscribe({
      next: () => {
        const roles = employee ? [...new Set([...u.roles, 'Employee'])] : u.roles.filter(r => r !== 'Employee');
        this.patch(u.id, { roles }); this.patchDetails(u.id, { roles, permissions: employee ? [...STANDARD_PERMISSIONS] : [] });
        this.busy.set(null); this.toast.success(employee ? `${this.name(u)} is now an employee. They must sign in again to activate staff access.` : `${this.name(u)} no longer has employee access. Their current sessions were signed out.`);
      },
      error: err => { this.busy.set(null); this.toast.error(err); }
    });
  }

  // ---- what an employee may do
  readonly permissions = PERMISSIONS;
  private studio = inject(StudioService);
  setPermission(p: CustomerDetails['profile'], permission: Permission, on: boolean) {
    const before = p.permissions ?? [], permissions = on ? [...before, permission] : before.filter(x => x !== permission);
    this.patchDetails(p.id, { permissions });
    this.studio.setPermissions(p.id, permissions).subscribe({ next: () => this.toast.success(`Saved. It applies the next time ${this.name(p)} loads the Studio.`), error: e => { this.patchDetails(p.id, { permissions: before }); this.toast.error(e, 'The permissions could not be saved.'); } });
  }
  async resetTwoStep(p: CustomerDetails['profile']) {
    if (!await this.confirm.ask({ title: `Turn off two-step sign-in for ${this.name(p)}?`, message: 'Use this when they lost their phone and their recovery codes. Make sure it is really them asking. They are signed out everywhere and can sign in with only their password.', confirmLabel: 'Turn off', danger: true })) return;
    this.studio.resetTwoStep(p.id).subscribe({ next: () => { this.patchDetails(p.id, { twoFactorEnabled: false }); this.toast.success('Two-step sign-in is off for this account.'); }, error: e => this.toast.error(e) });
  }

  copy(text: string) { navigator.clipboard?.writeText(text).then(() => this.toast.success('Copied to clipboard.')); }
  private patch(id: string, change: Partial<StudioUser>) { this.items.update(list => list.map(u => u.id === id ? { ...u, ...change } : u)); }
  private patchDetails(id: string, change: Partial<CustomerDetails['profile']>) { this.details.update(d => d && d.profile.id === id ? { ...d, profile: { ...d.profile, ...change } } : d); }
}
