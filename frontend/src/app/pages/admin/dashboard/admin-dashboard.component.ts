import { LiveService } from '../../../core/services/live.service';
import { ChangeDetectionStrategy, Component, LOCALE_ID, OnInit, computed, inject, signal, DestroyRef } from '@angular/core';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { StoreSettingsService } from '../../../core/services/store-settings.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { AuthService } from '../../../core/services/auth.service';
import { IconComponent } from '../ui/icon.component';
import { ToastService } from '../ui/feedback';
import { StoreInsightsComponent } from './store-insights.component';
import { ORDER_STATUSES, orderStatus } from '../ui/labels';

interface SalesPoint { date: string; revenue: number; orders: number; }
interface Stats {
  salesSeries: SalesPoint[]; revenue30: number; orders30: number; previousRevenue30: number; previousOrders30: number; newCustomers30: number;
  statusBreakdown: { status: number; count: number }[];
  lowStockProducts: { id: string; name: string; sku: string; stockQuantity: number; imageUrl?: string }[];
  totalUsers: number; totalProducts: number; totalOrders: number; totalRevenue: number; pendingOrders: number; lowStock: number;
  recentOrders: { id: string; orderNumber: string; total: number; status: number; createdAt: string; itemCount: number; customer?: string }[];
  topProducts: { productId: string; productName: string; quantity: number; revenue: number }[];
}

const TONE_COLORS: Record<string, string> = { warning: 'var(--s-warning)', info: 'var(--s-info)', brand: 'var(--s-brand)', success: 'var(--s-success)', danger: 'var(--s-danger)', neutral: 'var(--s-muted)' };

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, DecimalPipe, RouterLink, IconComponent, StoreInsightsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-dashboard.component.html'
})
export class AdminDashboardComponent implements OnInit {
  private ds = inject(DashboardService);
  private toast = inject(ToastService);
  private storeSettings = inject(StoreSettingsService);
  private locale = inject(LOCALE_ID);
  /** Store currency from Studio → Settings. */
  readonly currencyCode = computed(() => this.storeSettings.settings().currency);
  stats = signal<Stats | null>(null);
  loading = signal(true);
  failed = signal(false);
  hover = signal<number | null>(null);
  orderStatus = orderStatus;
  readonly auth = inject(AuthService);
  firstName = this.auth.user()?.firstName ?? '';
  readonly usualLow = computed(() => this.storeSettings.settings().lowStockThreshold);

  greeting = (() => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; })();

  kpis = computed(() => {
    const s = this.stats();
    if (!s) return [];
    const aov = s.orders30 ? s.revenue30 / s.orders30 : 0;
    const prevAov = s.previousOrders30 ? s.previousRevenue30 / s.previousOrders30 : 0;
    return [
      { label: 'Revenue', icon: 'dollar', value: s.revenue30, money: true, trend: this.trend(s.revenue30, s.previousRevenue30), note: `${this.money(s.totalRevenue)} all time` },
      { label: 'Orders', icon: 'cart', value: s.orders30, money: false, trend: this.trend(s.orders30, s.previousOrders30), note: `${s.pendingOrders} waiting to be confirmed` },
      { label: 'Average order', icon: 'receipt', value: aov, money: true, trend: this.trend(aov, prevAov), note: 'Per completed order' },
      { label: 'New customers', icon: 'users', value: s.newCustomers30, money: false, trend: null, note: `${s.totalUsers} accounts in total` }
    ];
  });

  // ---- Revenue chart geometry (viewBox 0 0 640 220)
  readonly W = 640; readonly H = 220; readonly PAD = { l: 8, r: 8, t: 16, b: 26 };
  chart = computed(() => {
    const series = this.stats()?.salesSeries ?? [];
    if (!series.length) return null;
    const max = Math.max(...series.map(p => p.revenue), 1);
    const nice = this.niceCeil(max);
    const w = this.W - this.PAD.l - this.PAD.r, h = this.H - this.PAD.t - this.PAD.b;
    const step = w / Math.max(1, series.length - 1);
    const pts = series.map((p, i) => ({ x: this.PAD.l + i * step, y: this.PAD.t + h - (p.revenue / nice) * h, p }));
    const line = pts.map((pt, i) => `${i ? 'L' : 'M'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
    const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${this.PAD.t + h} L${pts[0].x.toFixed(1)},${this.PAD.t + h} Z`;
    const grid = [0, 0.25, 0.5, 0.75, 1].map(f => ({ y: this.PAD.t + h - f * h, label: nice * f }));
    const ticks = pts.filter((_, i) => i % 7 === 0 || i === pts.length - 1);
    return { pts, line, area, grid, ticks, step, bottom: this.PAD.t + h };
  });
  hovered = computed(() => { const i = this.hover(); const c = this.chart(); return i === null || !c ? null : c.pts[i]; });

  // ---- Status donut
  donut = computed(() => {
    const rows = this.stats()?.statusBreakdown ?? [];
    const total = rows.reduce((a, r) => a + r.count, 0);
    const C = 2 * Math.PI * 42;
    let offset = 0;
    const segments = ORDER_STATUSES.map(s => {
      const count = rows.find(r => r.status === s.value)?.count ?? 0;
      const len = total ? (count / total) * C : 0;
      const seg = { ...s, count, color: TONE_COLORS[s.tone], dash: `${len} ${C - len}`, offset: -offset, pct: total ? Math.round(count / total * 100) : 0 };
      offset += len;
      return seg;
    });
    return { total, segments };
  });

  topMax = computed(() => Math.max(1, ...(this.stats()?.topProducts ?? []).map(p => p.quantity)));

  constructor() { inject(LiveService).on(['orders', 'products'], inject(DestroyRef), () => this.load()); }
  ngOnInit() { this.load(); }
  load() {
    this.loading.set(true); this.failed.set(false);
    this.ds.get().subscribe({
      next: s => { this.stats.set(s); this.loading.set(false); },
      error: err => { this.loading.set(false); this.failed.set(true); this.toast.error(err, 'The dashboard could not be loaded.'); }
    });
  }

  onChartMove(e: MouseEvent) {
    const c = this.chart(); if (!c) return;
    const svg = e.currentTarget as SVGElement;
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * this.W;
    this.hover.set(Math.max(0, Math.min(c.pts.length - 1, Math.round((x - this.PAD.l) / c.step))));
  }

  private trend(now: number, before: number) {
    if (!before) return now ? { up: true, label: 'New' } : null;
    const pct = ((now - before) / before) * 100;
    return { up: pct >= 0, label: `${pct >= 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) < 10 ? 1 : 0)}%` };
  }
  private niceCeil(v: number) { const p = Math.pow(10, Math.floor(Math.log10(v))); return Math.ceil(v / p) * p; }
  private money(v: number) { return new Intl.NumberFormat(this.locale, { style: 'currency', currency: this.storeSettings.settings().currency, maximumFractionDigits: 0 }).format(v); }
  compact(v: number) { return new Intl.NumberFormat(this.locale, { notation: 'compact', maximumFractionDigits: 1 }).format(v); }
}
