import { I18nService } from '../../core/i18n/i18n.service';
import { ChangeDetectionStrategy, Component, ViewEncapsulation, DestroyRef, ElementRef, HostListener, OnInit, computed, inject, signal, viewChild, NgZone, afterNextRender } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { filter } from 'rxjs';
import { AuthService, Permission } from '../../core/services/auth.service';
import { QuestionService } from '../../core/services/question.service';
import { OrderService } from '../../core/services/order.service';
import { IconComponent } from './ui/icon.component';
import { ConfirmDialogComponent, ToastsComponent } from './ui/feedback';
import { initials } from './ui/labels';
import { StudioEvents } from './studio-events';
import { ToastService } from './ui/feedback';
import { LiveService } from '../../core/services/live.service';
import { StaffChatService } from '../../core/services/chat.service';
import { StoreSettingsService, moneyText } from '../../core/services/store-settings.service';

type Need = Permission | 'admin';
interface NavItem { label: string; icon: string; link: string; exact?: boolean; badge?: () => number; need: Need; }
interface Command { label: string; hint: string; icon: string; need?: Need; run: () => void; }

/** On phones each table row becomes a card, where every value carries the name of its column. */
function nameCells(root: HTMLElement) {
  for (const table of Array.from(root.querySelectorAll<HTMLTableElement>('table.table'))) {
    const names = Array.from(table.tHead?.rows[0]?.cells ?? []).map(c => c.classList.contains('col-actions') || c.classList.contains('col-check') ? '' : c.textContent?.trim() ?? '');
    for (const body of Array.from(table.tBodies)) for (const row of Array.from(body.rows)) Array.from(row.cells).forEach((cell, i) => {
      const name = cell.colSpan > 1 ? '' : names[i] ?? '';
      if ((cell.dataset['label'] ?? '') !== name) cell.dataset['label'] = name;
    });
  }
}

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
  private questions = inject(QuestionService);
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
  waitingQuestions = signal(0);
  waitingChats = signal(0);
  private live = inject(LiveService);
  private chats = inject(StaffChatService);
  private toast = inject(ToastService);
  private store = inject(StoreSettingsService);

  paletteOpen = signal(false);
  paletteQuery = signal('');
  paletteIndex = signal(0);
  private paletteInput = viewChild<ElementRef<HTMLInputElement>>('paletteInput');

  userName = computed(() => { const u = this.auth.user(); return u ? `${u.firstName} ${u.lastName}`.trim() || u.email : ''; });
  userInitials = computed(() => initials(this.userName()));

  private readonly groups: { title: string; items: NavItem[] }[] = [
    { title: 'Point of sale', items: [{ label: 'Register', icon: 'receipt', link: '/pos', need: 'pos' }] },
    { title: 'Overview', items: [{ label: 'Dashboard', icon: 'dashboard', link: '/admin', exact: true, need: 'reports' }, { label: 'Reports', icon: 'trendUp', link: '/admin/reports', need: 'reports' }] },
    { title: 'Catalog', items: [
      { label: 'Products', icon: 'box', link: '/admin/products', need: 'products' },
      { label: 'Stock', icon: 'list', link: '/admin/stock', need: 'products' },
      { label: 'Categories', icon: 'folder', link: '/admin/categories', need: 'products' },
      { label: 'Brands', icon: 'tag', link: '/admin/brands', need: 'products' }
    ] },
    { title: 'Sales', items: [
      { label: 'Orders', icon: 'receipt', link: '/admin/orders', badge: () => this.pendingOrders(), need: 'orders' },
      { label: 'Deliveries', icon: 'truck', link: '/admin/deliveries', need: 'orders' },
      { label: 'Messages', icon: 'chat', link: '/admin/messages', badge: () => this.waitingChats(), need: 'support' },
      { label: 'Feedback', icon: 'note', link: '/admin/feedback', badge: () => this.waitingQuestions(), need: 'support' }
    ] },
    { title: 'Marketing', items: [
      { label: 'Coupons', icon: 'ticket', link: '/admin/coupons', need: 'marketing' },
      { label: 'Newsletters', icon: 'mail', link: '/admin/newsletters', need: 'marketing' }
    ] },
    { title: 'People', items: [{ label: 'Customers', icon: 'users', link: '/admin/users', need: 'admin' }] },
    { title: 'Store', items: [{ label: 'Settings', icon: 'settings', link: '/admin/settings', need: 'admin' }, { label: 'Records', icon: 'shield', link: '/admin/system', need: 'admin' }] }
  ];
  private allowed(need?: Need) { return !need || (need === 'admin' ? this.auth.isAdmin : this.auth.can(need)); }
  /** Only the pages this person may open. */
  readonly visibleGroups = computed(() => { this.auth.user(); return this.groups.map(g => ({ ...g, items: g.items.filter(i => this.allowed(i.need)) })).filter(g => g.items.length); });

  /** The phone's tab bar: this person's four most used pages, with everything else behind Menu. */
  readonly tabs = computed(() => {
    const mine = this.visibleGroups().flatMap(g => g.items);
    const first = ['/admin', '/admin/orders', '/admin/products', '/admin/messages', '/pos', '/admin/feedback', '/admin/stock', '/admin/coupons', '/admin/reports'];
    return first.map(l => mine.find(i => i.link === l)).filter((i): i is NavItem => !!i).slice(0, 4);
  });

  private content = viewChild<ElementRef<HTMLElement>>('content');
  private zone = inject(NgZone);
  private readonly cards = afterNextRender(() => this.zone.runOutsideAngular(() => {
    const root = this.content()?.nativeElement;
    if (!root) return;
    const watch = new MutationObserver(() => nameCells(root));
    watch.observe(root, { childList: true, subtree: true });
    nameCells(root);
    this.destroyRef.onDestroy(() => watch.disconnect());
  }));

  private readonly commands: Command[] = [
    ...this.groups.flatMap(g => g.items.map(i => ({ label: `Go to ${i.label}`, hint: g.title, icon: i.icon, need: i.need, run: () => this.router.navigate([i.link]) }))),
    { label: 'Add a product', hint: 'Create', icon: 'plus', need: 'products', run: () => this.router.navigate(['/admin/products'], { queryParams: { new: 1 } }) },
    { label: 'Create a coupon', hint: 'Create', icon: 'plus', need: 'marketing', run: () => this.router.navigate(['/admin/coupons'], { queryParams: { new: 1 } }) },
    { label: 'Add a category', hint: 'Create', icon: 'plus', need: 'products', run: () => this.router.navigate(['/admin/categories'], { queryParams: { new: 1 } }) },
    { label: 'View pending orders', hint: 'Sales', icon: 'receipt', need: 'orders', run: () => this.router.navigate(['/admin/orders'], { queryParams: { status: 0 } }) },
    { label: 'Toggle dark mode', hint: 'Preferences', icon: 'moon', run: () => this.toggleTheme() },
    { label: 'Open the storefront', hint: 'Navigate', icon: 'store', run: () => window.open('/', '_blank') }
  ];
  filteredCommands = computed(() => {
    const q = this.paletteQuery().trim().toLowerCase();
    const available = this.commands.filter(c => this.allowed(c.need));
    return q ? available.filter(c => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)) : available;
  });

  ngOnInit() {
    this.applyTitle();
    this.router.events.pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.applyTitle(); this.mobileNav.set(false); this.userMenu.set(false);
    });
    this.refreshPending(); this.refreshQuestions(); this.refreshChats();
    // Shoppers see "We're online now" while somebody has the Studio open.
    this.live.setAvailable(true);
    this.destroyRef.onDestroy(() => this.live.setAvailable(false));
    this.live.on(['orders'], this.destroyRef, () => this.refreshPending());
    this.live.on(['questions'], this.destroyRef, () => this.refreshQuestions());
    this.live.on(['chat'], this.destroyRef, () => this.refreshChats());
    this.live.newOrder$.pipe(filter(() => this.auth.can('orders')), takeUntilDestroyed(this.destroyRef)).subscribe(o => this.toast.show(`New order ${o.orderNumber}, ${moneyText(o.total, this.store.currency())}`, 'info', { label: 'Open', run: () => this.openOrder(o.id) }, 9000));
    this.live.chatMessage$.pipe(filter(m => !m.fromStaff && this.auth.can('support') && !this.router.url.startsWith('/admin/messages')), takeUntilDestroyed(this.destroyRef))
      .subscribe(m => this.toast.show(`${m.senderName}: ${m.text.length > 80 ? m.text.slice(0, 80) + '…' : m.text}`, 'info', { label: 'Reply', run: () => this.router.navigate(['/admin/messages'], { queryParams: { chat: m.conversationId } }) }, 9000));
    this.events.questionsChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refreshQuestions());
    this.events.ordersChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refreshPending());
  }

  private refreshChats() { if (this.auth.can('support')) this.chats.waitingCount().subscribe({ next: r => this.waitingChats.set(r.count), error: () => undefined }); }
  private openOrder(id: string) { void this.router.navigate(['/admin/orders'], { queryParams: { open: id } }); }

  private refreshPending() {
    if (!this.auth.can('orders')) return;
    this.orders.statusCounts().subscribe({ next: c => this.pendingOrders.set(c['Pending'] ?? 0), error: () => undefined });
  }

  private refreshQuestions() { if (this.auth.can('support')) this.questions.waitingCount().subscribe({ next: r => this.waitingQuestions.set(r.count), error: () => undefined }); }

  private applyTitle() {
    let r = this.route;
    while (r.firstChild) r = r.firstChild;
    const data = r.snapshot.data;
    this.pageTitle.set(data['title'] ?? 'Studio');
    this.pageSubtitle.set(data['subtitleKey'] ? this.i18n.t(data['subtitleKey']) : data['subtitle'] ?? '');
    const url = this.router.url.split('?')[0];
    const group = this.groups.find(g => g.items.some(i => i.link === url));
    this.crumbs.set(url === '/admin' ? [{ label: 'Studio' }] : [{ label: 'Studio', link: this.auth.staffHome }, ...(group ? [{ label: group.title }] : []), { label: this.pageTitle() }]);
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
