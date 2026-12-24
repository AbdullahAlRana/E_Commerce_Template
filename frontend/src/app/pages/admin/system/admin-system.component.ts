import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { ActivityEntry, ErrorEntry, StudioService } from '../../../core/services/studio.service';
import { DrawerComponent } from '../ui/drawer.component';
import { ToastService } from '../ui/feedback';
import { IconComponent } from '../ui/icon.component';
import { debounce } from '../ui/labels';
import { PaginationComponent } from '../ui/pagination.component';

const AREAS = ['Products', 'Categories', 'Brands', 'Orders', 'Payments', 'Returns', 'Inventory', 'Coupons', 'Campaigns', 'DeliveryZones', 'DeliveryPartners', 'Users', 'Settings', 'Pos', 'Upload'];
/** "SetPermissions" → "Set permissions". */
const words = (s: string) => { const t = s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

/** Who did what in the Studio, and what went wrong in the store. */
@Component({
  selector: 'app-admin-system', standalone: true, imports: [DatePipe, FormsModule, DrawerComponent, IconComponent, PaginationComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tabs" role="tablist" aria-label="Records"><button type="button" role="tab" class="tab" [class.active]="tab() === 'activity'" [attr.aria-selected]="tab() === 'activity'" (click)="go('activity')">Staff activity</button><button type="button" role="tab" class="tab" [class.active]="tab() === 'errors'" [attr.aria-selected]="tab() === 'errors'" (click)="go('errors')">Errors</button></div>
    <div class="card card-flush">
      @if (tab() === 'activity') {
        <div class="toolbar"><label class="search-field"><s-icon name="search" [size]="16" /><input type="search" placeholder="Search by person or details" [ngModel]="search()" (ngModelChange)="search.set($event); later()" aria-label="Search activity" /></label>
          <select class="input" [ngModel]="area()" (ngModelChange)="area.set($event); page.set(1); load()" aria-label="Area"><option value="">Every area</option>@for (a of areas; track a) { <option [value]="a">{{ words(a) }}</option> }</select></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Result</th></tr></thead><tbody>
          @for (a of activity(); track a.id) { <tr class="clickable" (click)="entry.set(a)"><td>{{ a.createdAt | date:'MMM d, y' }}<div class="sub">{{ a.createdAt | date:'h:mm:ss a' }}</div></td><td>{{ a.userName }}</td><td><button type="button" class="link-plain"><strong>{{ words(a.area) }}</strong>: {{ words(a.action) }}</button></td><td><span class="badge" [class.badge-success]="a.statusCode < 400" [class.badge-warning]="a.statusCode >= 400">{{ a.statusCode < 400 ? 'Done' : 'Refused' }}</span></td></tr> }
          @empty { <tr><td colspan="4"><div class="empty">{{ loading() ? 'Loading…' : 'Nothing recorded yet.' }}</div></td></tr> }</tbody></table></div>
        <studio-pagination [page]="page()" [pageSize]="pageSize()" [total]="total()" (pageChange)="page.set($event); load()" (pageSizeChange)="pageSize.set($event); page.set(1); load()" />
      } @else {
        <div class="toolbar"><select class="input" [ngModel]="resolved()" (ngModelChange)="resolved.set($event); load()" aria-label="Show"><option [ngValue]="false">Open</option><option [ngValue]="true">Solved</option></select></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Error</th><th>Where</th><th class="num">Times</th><th>Last seen</th></tr></thead><tbody>
          @for (e of errors(); track e.id) { <tr class="clickable" (click)="error.set(e)"><td><button type="button" class="link-plain"><strong>{{ e.message.slice(0, 140) }}</strong></button></td><td>{{ e.source === 'store' ? 'Storefront' : 'Server' }}</td><td class="num">{{ e.count }}</td><td>{{ e.lastSeenAt | date:'MMM d, h:mm a' }}</td></tr> }
          @empty { <tr><td colspan="4"><div class="empty">@if (loading()) { <p>Loading…</p> } @else { <div class="empty-icon"><s-icon name="check" [size]="22" /></div><h3>{{ resolved() ? 'Nothing here' : 'No open errors' }}</h3><p>When something unexpected goes wrong, it appears here and you get an email.</p> }</div></td></tr> }</tbody></table></div>
      }
    </div>
    <studio-drawer [open]="!!entry()" [eyebrow]="entry()?.userName ?? ''" [title]="entry() ? words(entry()!.area) + ': ' + words(entry()!.action) : ''" (closed)="entry.set(null)">
      @if (entry(); as a) { <dl class="totals"><div><dt>When</dt><dd>{{ a.createdAt | date:'medium' }}</dd></div>@if (a.targetId) { <div><dt>Record</dt><dd class="mono">{{ a.targetId }}</dd></div> }@if (a.ipAddress) { <div><dt>From</dt><dd class="mono">{{ a.ipAddress }}</dd></div> }<div><dt>Result</dt><dd>{{ a.statusCode < 400 ? 'Done' : 'Refused' }} ({{ a.statusCode }})</dd></div></dl>@if (a.details) { <h3>What was sent</h3><pre class="raw">{{ pretty(a.details) }}</pre> } }
      <div drawer-footer class="drawer-actions"><button type="button" class="btn btn-ghost" (click)="entry.set(null)">Close</button></div>
    </studio-drawer>
    <studio-drawer [open]="!!error()" [wide]="true" [eyebrow]="error()?.source === 'store' ? 'Storefront error' : 'Server error'" [title]="(error()?.message ?? '').slice(0, 120)" (closed)="error.set(null)">
      @if (error(); as e) { <dl class="totals"><div><dt>Seen</dt><dd>{{ e.count }} {{ e.count === 1 ? 'time' : 'times' }}</dd></div><div><dt>First</dt><dd>{{ e.firstSeenAt | date:'medium' }}</dd></div><div><dt>Last</dt><dd>{{ e.lastSeenAt | date:'medium' }}</dd></div>@if (e.url) { <div><dt>Page</dt><dd class="mono">{{ e.url }}</dd></div> }</dl><pre class="raw">{{ e.message }}{{ e.detail ? '\n\n' + e.detail : '' }}</pre> }
      <div drawer-footer class="drawer-actions"><button type="button" class="btn btn-ghost" (click)="error.set(null)">Close</button><span class="spacer"></span>@if (error() && !error()!.resolvedAt) { <button type="button" class="btn btn-primary" (click)="solve()"><s-icon name="check" [size]="16" />Mark as solved</button> }</div>
    </studio-drawer>`,
  styles: `.raw { max-height: 420px; margin: 0; padding: 14px; overflow: auto; border: 1px solid var(--s-border); border-radius: var(--s-radius-sm); background: var(--s-surface-2); font-size: 12.5px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; } .tabs { margin-bottom: var(--s-gap); }`
})
export class AdminSystemComponent implements OnInit {
  private api = inject(StudioService); private toast = inject(ToastService); private route = inject(ActivatedRoute);
  readonly areas = AREAS; readonly words = words;
  tab = signal<'activity' | 'errors'>('activity'); loading = signal(true); page = signal(1); pageSize = signal(50); total = signal(0); search = signal(''); area = signal(''); resolved = signal(false);
  activity = signal<ActivityEntry[]>([]); errors = signal<ErrorEntry[]>([]); entry = signal<ActivityEntry | null>(null); error = signal<ErrorEntry | null>(null);
  later = debounce(() => { this.page.set(1); this.load(); }, 300);
  ngOnInit() { this.go(this.route.snapshot.queryParamMap.get('tab') === 'errors' ? 'errors' : 'activity'); }
  go(t: 'activity' | 'errors') { this.tab.set(t); this.load(); }
  load() {
    this.loading.set(true);
    const fail = (e: unknown) => { this.loading.set(false); this.toast.error(e, 'This list could not be loaded.'); };
    if (this.tab() === 'errors') this.api.errors(this.resolved()).subscribe({ next: r => { this.errors.set(r); this.loading.set(false); }, error: fail });
    else this.api.activity({ page: this.page(), pageSize: this.pageSize(), area: this.area(), search: this.search().trim() }).subscribe({ next: r => { this.activity.set(r.items); this.total.set(r.totalCount); this.loading.set(false); }, error: fail });
  }
  pretty(s: string) { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } }
  solve() { const e = this.error()!; this.api.resolveError(e.id).subscribe({ next: () => { this.error.set(null); this.toast.success('Marked as solved. If it happens again, it comes back.'); this.load(); }, error: x => this.toast.error(x) }); }
}
