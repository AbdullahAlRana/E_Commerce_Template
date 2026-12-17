import { I18nService } from '../../core/i18n/i18n.service';
import { ChangeDetectionStrategy, Component, ViewEncapsulation, DestroyRef, ElementRef, HostListener, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { filter } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { OrderService } from '../../core/services/order.service';
import { IconComponent } from './ui/icon.component';
import { ConfirmDialogComponent, ToastsComponent } from './ui/feedback';
import { initials } from './ui/labels';
import { StudioEvents } from './studio-events';

interface NavItem { label: string; icon: string; link: string; exact?: boolean; badge?: () => number; }
interface Command { label: string; hint: string; icon: string; run: () => void; }

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [RouterLink, RouterOutlet, RouterLinkActive, FormsModule, IconComponent, ToastsComponent, ConfirmDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin.component.html',
  // Global (unencapsulated) but lazy-loaded with the Studio, and scoped under .studio in the file itself.
  styleUrl: './studio.css',
  encapsulation: ViewEncapsulation.None
})
export class AdminComponent implements OnInit {
  auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private orders = inject(OrderService);
  private events = inject(StudioEvents);
  private destroyRef = inject(DestroyRef);

  collapsed = signal(localStorage.getItem('studio.sidebar') === 'collapsed');
  theme = signal<'light' | 'dark'>((localStorage.getItem('studio.theme') as 'light' | 'dark') || (matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  mobileNav = signal(false);
  userMenu = signal(false);
  readonly i18n = inject(I18nService);
  pageTitle = signal('Dashboard');
  pageSubtitle = signal('');
  /** Studio › Section group › Page, shown above the page title. */
  crumbs = signal<{ label: string; link?: string }[]>([]);
  pendingOrders = signal(0);

  paletteOpen = signal(false);
  paletteQuery = signal('');
  paletteIndex = signal(0);
  private paletteInput = viewChild<ElementRef<HTMLInputElement>>('paletteInput');

  userName = computed(() => { const u = this.auth.user(); return u ? `${u.firstName} ${u.lastName}`.trim() || u.email : ''; });
  userInitials = computed(() => initials(this.userName()));

  readonly groups: { title: string; items: NavItem[] }[] = [
    { title: 'Point of sale', items: [{ label: 'Register', icon: 'receipt', link: '/pos' }] },
    { title: 'Overview', items: [{ label: 'Dashboard', icon: 'dashboard', link: '/admin', exact: true }] },
    { title: 'Catalog', items: [
      { label: 'Products', icon: 'box', link: '/admin/products' },
      { label: 'Categories', icon: 'folder', link: '/admin/categories' },
      { label: 'Brands', icon: 'tag', link: '/admin/brands' }
    ] },
    { title: 'Sales', items: [
      { label: 'Orders', icon: 'receipt', link: '/admin/orders', badge: () => this.pendingOrders() },
      { label: 'Deliveries', icon: 'truck', link: '/admin/deliveries' },
      { label: 'Coupons', icon: 'ticket', link: '/admin/coupons' }
    ] },
    { title: 'People', items: [{ label: 'Customers', icon: 'users', link: '/admin/users' }] },
    { title: 'Store', items: [{ label: 'Settings', icon: 'command', link: '/admin/settings' }] }
  ];
  get visibleGroups() {
    if (this.auth.isAdmin) return this.groups;
    return this.groups
      .filter(g => g.title === 'Point of sale' || g.title === 'Catalog' || g.title === 'Sales')
      .map(g => g.title === 'Sales' ? { ...g, items: g.items.filter(i => i.label === 'Orders' || i.label === 'Deliveries') } : g);
  }

  private readonly commands: Command[] = [
    ...this.groups.flatMap(g => g.items.map(i => ({ label: `Go to ${i.label}`, hint: g.title, icon: i.icon, run: () => this.router.navigate([i.link]) }))),
    { label: 'Add a product', hint: 'Create', icon: 'plus', run: () => this.router.navigate(['/admin/products'], { queryParams: { new: 1 } }) },
    { label: 'Create a coupon', hint: 'Create', icon: 'plus', run: () => this.router.navigate(['/admin/coupons'], { queryParams: { new: 1 } }) },
    { label: 'Add a category', hint: 'Create', icon: 'plus', run: () => this.router.navigate(['/admin/categories'], { queryParams: { new: 1 } }) },
    { label: 'View pending orders', hint: 'Sales', icon: 'receipt', run: () => this.router.navigate(['/admin/orders'], { queryParams: { status: 0 } }) },
    { label: 'Toggle dark mode', hint: 'Preferences', icon: 'moon', run: () => this.toggleTheme() },
    { label: 'Open the storefront', hint: 'Navigate', icon: 'store', run: () => window.open('/', '_blank') }
  ];
  filteredCommands = computed(() => {
    const q = this.paletteQuery().trim().toLowerCase();
    const available = this.auth.isAdmin ? this.commands : this.commands.filter(c => !['Go to Dashboard', 'Go to Coupons', 'Go to Customers', 'Create a coupon'].includes(c.label));
    return q ? available.filter(c => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)) : available;
  });

  ngOnInit() {
    this.applyTitle();
    this.router.events.pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.applyTitle(); this.mobileNav.set(false); this.userMenu.set(false);
    });
    this.refreshPending();
    this.events.ordersChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refreshPending());
  }

  private refreshPending() {
    this.orders.statusCounts().subscribe({ next: c => this.pendingOrders.set(c['Pending'] ?? 0), error: () => undefined });
  }

  private applyTitle() {
    let r = this.route;
    while (r.firstChild) r = r.firstChild;
    const data = r.snapshot.data;
    this.pageTitle.set(data['title'] ?? 'Studio');
    this.pageSubtitle.set(data['subtitleKey'] ? this.i18n.t(data['subtitleKey']) : data['subtitle'] ?? '');
    const url = this.router.url.split('?')[0];
    const group = this.groups.find(g => g.items.some(i => i.link === url));
    this.crumbs.set(url === '/admin' ? [{ label: 'Studio' }] : [{ label: 'Studio', link: '/admin' }, ...(group ? [{ label: group.title }] : []), { label: this.pageTitle() }]);
    document.title = `${this.pageTitle()} · Studio`;
  }

  toggleSidebar() {
    this.collapsed.update(v => !v);
    localStorage.setItem('studio.sidebar', this.collapsed() ? 'collapsed' : 'expanded');
  }
  toggleTheme() {
    this.theme.update(t => t === 'dark' ? 'light' : 'dark');
    localStorage.setItem('studio.theme', this.theme());
  }

  openPalette() {
    this.paletteQuery.set(''); this.paletteIndex.set(0); this.paletteOpen.set(true);
    setTimeout(() => this.paletteInput()?.nativeElement.focus());
  }
  closePalette() { this.paletteOpen.set(false); }
  runCommand(c: Command) { this.closePalette(); c.run(); }
  paletteKey(e: KeyboardEvent) {
    const list = this.filteredCommands();
    if (e.key === 'ArrowDown') { e.preventDefault(); this.paletteIndex.set((this.paletteIndex() + 1) % Math.max(1, list.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.paletteIndex.set((this.paletteIndex() - 1 + list.length) % Math.max(1, list.length)); }
    else if (e.key === 'Enter') { e.preventDefault(); const c = list[this.paletteIndex()]; if (c) this.runCommand(c); }
    else if (e.key === 'Escape') { this.closePalette(); }
  }

  @HostListener('document:keydown', ['$event'])
  shortcut(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); this.paletteOpen() ? this.closePalette() : this.openPalette(); }
  }
  @HostListener('document:click', ['$event'])
  outside(e: MouseEvent) {
    if (this.userMenu() && !(e.target as HTMLElement).closest('.user-menu')) this.userMenu.set(false);
  }
}
