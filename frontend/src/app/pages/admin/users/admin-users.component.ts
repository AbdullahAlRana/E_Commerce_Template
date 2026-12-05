import { ChangeDetectionStrategy, Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { UserService } from '../../../core/services/user.service';
import { AuthService } from '../../../core/services/auth.service';
import { IconComponent } from '../ui/icon.component';
import { PaginationComponent } from '../ui/pagination.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { debounce, initials } from '../ui/labels';

interface StudioUser { id: string; email: string; firstName: string; lastName: string; phone?: string; roles: string[]; isActive: boolean; createdAt: string; }

@Component({
  selector: 'app-admin-users',
  standalone: true,
  imports: [DatePipe, FormsModule, IconComponent, PaginationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-users.component.html'
})
export class AdminUsersComponent implements OnInit {
  private svc = inject(UserService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private auth = inject(AuthService);

  items = signal<StudioUser[]>([]);
  total = signal(0);
  loading = signal(true);
  search = signal('');
  role = signal<'' | 'Admin' | 'Customer'>('');
  status = signal<'' | 'active' | 'inactive'>('');
  page = signal(1);
  pageSize = signal(20);
  menuFor = signal<string | null>(null);
  busy = signal<string | null>(null);
  meId = this.auth.user()?.id;
  initials = initials;

  /** Role and status are filtered on the current page (the API pages and searches). */
  visible = computed(() => this.items().filter(u =>
    (!this.role() || (this.role() === 'Admin' ? u.roles.includes('Admin') : !u.roles.includes('Admin'))) &&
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
  name(u: StudioUser) { return `${u.firstName} ${u.lastName}`.trim() || u.email; }
  isAdmin(u: StudioUser) { return u.roles.includes('Admin'); }

  toggleMenu(id: string, e: Event) { e.stopPropagation(); this.menuFor.set(this.menuFor() === id ? null : id); }
  @HostListener('document:click') closeMenus() { this.menuFor.set(null); }

  async setActive(u: StudioUser, active: boolean) {
    this.menuFor.set(null);
    if (!active && !await this.confirm.ask({ title: `Deactivate ${this.name(u)}?`, message: 'They won’t be able to sign in until you reactivate the account. Their orders are kept.', confirmLabel: 'Deactivate', danger: true })) return;
    this.busy.set(u.id);
    this.svc.setActive(u.id, active).subscribe({
      next: () => { this.patch(u.id, { isActive: active }); this.busy.set(null); this.toast.success(`${this.name(u)} ${active ? 'reactivated' : 'deactivated'}.`); },
      error: err => { this.busy.set(null); this.toast.error(err); }
    });
  }

  async setAdmin(u: StudioUser, admin: boolean) {
    this.menuFor.set(null);
    const ok = await this.confirm.ask(admin
      ? { title: `Make ${this.name(u)} an admin?`, message: 'Admins can open the Studio and change products, orders, coupons and other accounts.', confirmLabel: 'Grant admin access' }
      : { title: `Remove admin access for ${this.name(u)}?`, message: 'They’ll keep their customer account but lose access to the Studio.', confirmLabel: 'Remove access', danger: true });
    if (!ok) return;
    this.busy.set(u.id);
    (admin ? this.svc.assignRole(u.id, 'Admin') : this.svc.removeRole(u.id, 'Admin')).subscribe({
      next: () => {
        this.patch(u.id, { roles: admin ? [...new Set([...u.roles, 'Admin'])] : u.roles.filter(r => r !== 'Admin') });
        this.busy.set(null); this.toast.success(admin ? `${this.name(u)} is now an admin.` : `${this.name(u)} is no longer an admin.`);
      },
      error: err => { this.busy.set(null); this.toast.error(err); }
    });
  }

  copy(text: string) { navigator.clipboard?.writeText(text).then(() => this.toast.success('Email copied.')); }
  private patch(id: string, change: Partial<StudioUser>) { this.items.update(list => list.map(u => u.id === id ? { ...u, ...change } : u)); }
}
