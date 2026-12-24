import { allPages } from '../../../core/services/all-pages';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LiveService } from '../../../core/services/live.service';
import { StoreSettingsService } from '../../../core/services/store-settings.service';
import { ChangeDetectionStrategy, Component, LOCALE_ID, OnInit, computed, inject, signal, DestroyRef } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { CouponService } from '../../../core/services/coupon.service';
import { IconComponent } from '../ui/icon.component';
import { DrawerComponent } from '../ui/drawer.component';
import { ConfirmService, ToastService } from '../ui/feedback';
import { Tone } from '../ui/labels';

export interface Coupon { id: string; code: string; type: number; value: number; minOrderAmount?: number | null; maxDiscount?: number | null; startDate: string; endDate: string; usageLimit?: number | null; usedCount: number; isActive: boolean; }
interface CouponForm { code: string; type: number; value: number | null; minOrderAmount: number | null; maxDiscount: number | null; usageLimit: number | null; start: string; end: string; isActive: boolean; }

/** yyyy-MM-ddTHH:mm in local time, as <input type="datetime-local"> expects. */
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const empty = (): CouponForm => ({ code: '', type: 0, value: 10, minOrderAmount: null, maxDiscount: null, usageLimit: null, start: toLocalInput(new Date()), end: toLocalInput(new Date(Date.now() + 30 * 864e5)), isActive: true });

@Component({
  selector: 'app-admin-coupons',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule, IconComponent, DrawerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-coupons.component.html'
})
export class AdminCouponsComponent implements OnInit {
  readonly currencySymbol = inject(StoreSettingsService).currencySymbol;
  private storeSettings = inject(StoreSettingsService);
  private locale = inject(LOCALE_ID);
  private svc = inject(CouponService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroy = inject(DestroyRef);

  items = signal<Coupon[]>([]);
  loading = signal(true);
  search = signal('');
  filter = signal<'' | 'active' | 'scheduled' | 'expired' | 'disabled'>('');
  filtered = computed(() => {
    const q = this.search().trim().toUpperCase(), f = this.filter();
    return this.items().filter(c => (!q || c.code.includes(q)) && (!f || this.state(c).key === f || (f === 'expired' && this.state(c).key === 'used')));
  });
  summary = computed(() => {
    const list = this.items();
    return { active: list.filter(c => this.state(c).key === 'active').length, redemptions: list.reduce((a, c) => a + c.usedCount, 0), scheduled: list.filter(c => this.state(c).key === 'scheduled').length };
  });

  drawerOpen = signal(false);
  editing = signal<Coupon | null>(null);
  form = signal<CouponForm>(empty());
  private snapshot = '';
  submitted = signal(false);
  saving = signal(false);
  errors = computed(() => {
    const f = this.form(), e: Record<string, string> = {};
    if (!/^[A-Z0-9_-]{3,32}$/.test(f.code)) e['code'] = 'Use 3–32 letters, numbers, dashes or underscores.';
    else if (this.items().some(c => c.code === f.code && c.id !== this.editing()?.id)) e['code'] = 'That code already exists.';
    if (f.value === null || f.value <= 0) e['value'] = 'Enter a value above 0.';
    else if (f.type === 0 && f.value > 100) e['value'] = 'A percentage can’t exceed 100.';
    if (f.minOrderAmount !== null && f.minOrderAmount < 0) e['minOrderAmount'] = 'Can’t be negative.';
    if (f.maxDiscount !== null && f.maxDiscount <= 0) e['maxDiscount'] = 'Enter an amount above 0 or leave empty.';
    if (f.usageLimit !== null && (f.usageLimit < 1 || !Number.isInteger(f.usageLimit))) e['usageLimit'] = 'Enter a whole number of 1 or more.';
    if (!f.start || !f.end || new Date(f.end) <= new Date(f.start)) e['end'] = 'End must be after the start.';
    return e;
  });
  preview = computed(() => {
    const f = this.form();
    if (!f.value) return '';
    const money = (v: number) => new Intl.NumberFormat(this.locale, { style: 'currency', currency: this.storeSettings.settings().currency }).format(v);
    let s = f.type === 0 ? `${f.value}% off` : `${money(f.value)} off`;
    s += f.minOrderAmount ? ` orders of ${money(f.minOrderAmount)} or more` : ' any order';
    if (f.type === 0 && f.maxDiscount) s += `, up to ${money(f.maxDiscount)}`;
    if (f.usageLimit) s += ` · first ${f.usageLimit} use${f.usageLimit > 1 ? 's' : ''}`;
    return s;
  });

  constructor() { inject(LiveService).on(['coupons'], inject(DestroyRef), () => this.load()); }
  ngOnInit() {
    this.load();
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(q => { if (q.get('new')) { this.openCreate(); void this.router.navigate([], { queryParams: {}, replaceUrl: true }); } });
  }
  load() {
    this.loading.set(true);
    allPages<Coupon>(p => this.svc.getAll(p)).subscribe({
      next: list => { this.items.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); this.toast.error(err, 'Coupons could not be loaded.'); }
    });
  }

  state(c: Coupon): { key: string; label: string; tone: Tone } {
    const now = Date.now();
    if (!c.isActive) return { key: 'disabled', label: 'Disabled', tone: 'neutral' };
    if (new Date(c.startDate).getTime() > now) return { key: 'scheduled', label: 'Scheduled', tone: 'info' };
    if (new Date(c.endDate).getTime() < now) return { key: 'expired', label: 'Expired', tone: 'danger' };
    if (c.usageLimit && c.usedCount >= c.usageLimit) return { key: 'used', label: 'Used up', tone: 'warning' };
    return { key: 'active', label: 'Active', tone: 'success' };
  }
  usage(c: Coupon) { return c.usageLimit ? Math.min(100, (c.usedCount / c.usageLimit) * 100) : 0; }
  daysLeft(c: Coupon) { return Math.ceil((new Date(c.endDate).getTime() - Date.now()) / 864e5); }

  openCreate() { this.editing.set(null); this.setForm({ ...empty(), code: this.randomCode() }); this.drawerOpen.set(true); }
  openEdit(c: Coupon) {
    this.editing.set(c);
    this.setForm({ code: c.code, type: c.type, value: c.value, minOrderAmount: c.minOrderAmount ?? null, maxDiscount: c.maxDiscount ?? null, usageLimit: c.usageLimit ?? null,
      start: toLocalInput(new Date(c.startDate)), end: toLocalInput(new Date(c.endDate)), isActive: c.isActive });
    this.drawerOpen.set(true);
  }
  private setForm(f: CouponForm) { this.form.set(f); this.snapshot = JSON.stringify(f); this.submitted.set(false); }
  patch(change: Partial<CouponForm>) { this.form.update(f => ({ ...f, ...change })); }
  num(v: unknown): number | null { return v === '' || v === null || v === undefined || Number.isNaN(+v!) ? null : +v!; }
  generate() { this.patch({ code: this.randomCode() }); }
  setCode(v: string) { this.patch({ code: (v ?? '').toUpperCase().replace(/\s+/g, '') }); }
  private randomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return 'SAVE-' + Array.from(crypto.getRandomValues(new Uint32Array(6)), n => chars[n % chars.length]).join('');
  }
  async closeDrawer() {
    if (JSON.stringify(this.form()) !== this.snapshot && !await this.confirm.ask({ title: 'Discard changes?', message: 'You have unsaved changes to this coupon.', confirmLabel: 'Discard', danger: true })) return;
    this.drawerOpen.set(false);
  }

  save() {
    this.submitted.set(true);
    if (Object.keys(this.errors()).length) return;
    const f = this.form(), edit = this.editing();
    const body = { code: f.code, type: f.type, value: f.value, minOrderAmount: f.minOrderAmount, maxDiscount: f.type === 0 ? f.maxDiscount : null, usageLimit: f.usageLimit,
      startDate: new Date(f.start).toISOString(), endDate: new Date(f.end).toISOString(), isActive: f.isActive };
    this.saving.set(true);
    (edit ? this.svc.update(edit.id, body) : this.svc.create(body)).subscribe({
      next: (c: Coupon) => { this.saving.set(false); this.snapshot = JSON.stringify(this.form()); this.drawerOpen.set(false); this.toast.success(`${c.code} ${edit ? 'saved' : 'created'}.`, { label: 'Copy code', run: () => this.copy(c.code) }); this.load(); },
      error: err => { this.saving.set(false); this.toast.error(err, 'The coupon could not be saved.'); }
    });
  }

  toggleActive(c: Coupon) {
    this.svc.update(c.id, { ...c, isActive: !c.isActive }).subscribe({
      next: () => { this.items.update(list => list.map(x => x.id === c.id ? { ...x, isActive: !c.isActive } : x)); this.toast.success(`${c.code} ${!c.isActive ? 'enabled' : 'disabled'}.`); },
      error: err => this.toast.error(err)
    });
  }
  async remove(c: Coupon) {
    if (!await this.confirm.ask({ title: `Delete ${c.code}?`, message: 'Customers won’t be able to use this code any more. Orders that already used it are unaffected.', confirmLabel: 'Delete coupon', danger: true })) return;
    this.svc.delete(c.id).subscribe({ next: () => { this.toast.success(`${c.code} deleted.`); this.load(); }, error: err => this.toast.error(err, 'The coupon could not be deleted.') });
  }
  copy(code: string) { navigator.clipboard?.writeText(code).then(() => this.toast.success(`${code} copied.`)); }
}
