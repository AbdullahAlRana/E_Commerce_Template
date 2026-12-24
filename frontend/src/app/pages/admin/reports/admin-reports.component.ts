import { ChangeDetectionStrategy, Component, LOCALE_ID, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SalesReport, StudioService } from '../../../core/services/studio.service';
import { StoreSettingsService } from '../../../core/services/store-settings.service';
import { saveFile } from '../../../shared/save-file';
import { ToastService } from '../ui/feedback';
import { IconComponent } from '../ui/icon.component';

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** What the store earned: profit, returning customers and coupon results. */
/** The API leaves out days without sales; the chart must show them as zero. `to` is the day after the last one. */
function everyDay(r: SalesReport): SalesReport['days'] {
  const known = new Map(r.days.map(d => [iso(new Date(d.day)), d])), days: SalesReport['days'] = [];
  for (let t = Date.parse(r.from); t < Date.parse(r.to); t += DAY) { const day = iso(new Date(t)); days.push(known.get(day) ?? { day: `${day}T00:00:00Z`, revenue: 0, profit: 0 }); }
  return days;
}

@Component({
  selector: 'app-admin-reports', standalone: true, imports: [CurrencyPipe, DatePipe, DecimalPipe, FormsModule, IconComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page-head">
      <div class="segmented" role="group" aria-label="Period">@for (p of periods; track p.days) { <button type="button" [class.active]="preset() === p.days" [attr.aria-pressed]="preset() === p.days" (click)="last(p.days)">{{ p.label }}</button> }</div>
      <div class="page-actions dates"><input class="input input-sm" type="date" aria-label="From" [max]="to()" [ngModel]="from()" (ngModelChange)="range($event, to())" /><span class="muted">to</span><input class="input input-sm" type="date" aria-label="To" [min]="from()" [max]="today" [ngModel]="to()" (ngModelChange)="range(from(), $event)" />
        <button type="button" class="btn btn-ghost" (click)="csv()" [disabled]="!data()?.products?.length"><s-icon name="arrowDown" [size]="16" />Export</button></div>
    </section>
    @if (data(); as d) {
      <div class="kpi-grid" [class.is-dim]="loading()">
        <div class="card kpi"><div class="kpi-top"><span class="kpi-label">Sales</span></div><div class="kpi-value">{{ d.totals.revenue | currency:code():'symbol':'1.0-0' }}</div><div class="kpi-foot"><span class="muted">{{ d.totals.orders | number }} orders, {{ d.totals.units | number }} items</span></div></div>
        <div class="card kpi"><div class="kpi-top"><span class="kpi-label">Cost of goods</span></div><div class="kpi-value">{{ d.totals.cost | currency:code():'symbol':'1.0-0' }}</div><div class="kpi-foot"><span class="muted">{{ d.totals.unitsWithoutCost ? 'Unknown for ' + d.totals.unitsWithoutCost + ' items' : 'Known for every item' }}</span></div></div>
        <div class="card kpi"><div class="kpi-top"><span class="kpi-label">Profit on goods</span></div><div class="kpi-value">{{ profit() | currency:code():'symbol':'1.0-0' }}</div><div class="kpi-foot"><span class="muted">{{ margin() === null ? 'Enter product costs to see it' : margin() + '% of sales' }}</span></div></div>
        <div class="card kpi"><div class="kpi-top"><span class="kpi-label">Returning customers</span></div><div class="kpi-value">{{ share() === null ? '—' : share() + '%' }}</div><div class="kpi-foot"><span class="muted">{{ d.customers.returning | number }} came back, {{ d.customers.new | number }} new</span></div></div>
      </div>
      @if (d.totals.unitsWithoutCost) { <p class="notice"><s-icon name="info" [size]="17" /><span>Items sold before their cost was entered are left out of the profit. Enter what products cost you in Products or Stock; it counts for sales from then on.</span></p> }

      <section class="card">
        <div class="card-head"><div><h3>Sales and profit per day</h3><p class="muted">After discounts and returns, without tax and delivery</p></div><ul class="keys"><li><i class="s1"></i>Sales</li><li><i class="s2"></i>Profit</li></ul></div>
        @if (chart(); as c) {
          <div class="plot" (pointermove)="move($event)" (pointerleave)="hover.set(null)">
            <svg [attr.viewBox]="'0 0 ' + W + ' ' + H" preserveAspectRatio="none" role="img" [attr.aria-label]="'Sales and profit per day from ' + from() + ' to ' + to() + '. The table below has the numbers.'">
              @for (g of c.grid; track g.label) { <line x1="0" [attr.x2]="W" [attr.y1]="g.y" [attr.y2]="g.y" class="grid" [class.zero]="g.label === 0" /> }
              <path [attr.d]="c.revenue" class="line s1" /><path [attr.d]="c.profit" class="line s2" />
              @if (point(); as p) { <line [attr.x1]="p.x" [attr.x2]="p.x" y1="0" [attr.y2]="H" class="cursor" /> }
            </svg>
            @for (g of c.grid; track g.label) { <span class="y" [style.top.%]="g.y / H * 100">{{ short(g.label) }}</span> }
            @if (point(); as p) { <i class="dot s1" [style.left.%]="p.x / W * 100" [style.top.%]="p.y1 / H * 100"></i><i class="dot s2" [style.left.%]="p.x / W * 100" [style.top.%]="p.y2 / H * 100"></i>
              <div class="tip" [class.left]="p.x > W / 2" [style.left.%]="p.x / W * 100"><span>{{ p.d.day | date:'EEE, MMM d':'UTC' }}</span><b><i class="s1"></i>{{ p.d.revenue | currency }}</b><b><i class="s2"></i>{{ p.d.profit | currency }}</b></div> }
          </div>
          <div class="x"><span>{{ d.days[0].day | date:'MMM d':'UTC' }}</span><span>{{ d.days[d.days.length - 1].day | date:'MMM d':'UTC' }}</span></div>
          <details><summary>Show the numbers</summary><div class="table-wrap scroll"><table class="table table-plain"><thead><tr><th>Day</th><th class="num">Sales</th><th class="num">Profit</th></tr></thead><tbody>@for (x of d.days; track x.day) { <tr><td>{{ x.day | date:'MMM d, y':'UTC' }}</td><td class="num">{{ x.revenue | currency }}</td><td class="num">{{ x.profit | currency }}</td></tr> }</tbody></table></div></details>
        } @else { <p class="empty">Nothing was sold in this period.</p> }
      </section>

      <section class="card card-flush"><div class="card-head padded"><div><h3>Products</h3><p class="muted">Best sellers by sales</p></div></div><div class="table-wrap"><table class="table"><thead><tr><th>Product</th><th class="num">Sold</th><th class="num">Sales</th><th class="num">Profit</th><th class="num">Margin</th></tr></thead><tbody>
        @for (p of d.products; track p.productId) { <tr><td><strong>{{ p.name }}</strong></td><td class="num">{{ p.units | number }}</td><td class="num">{{ p.revenue | currency }}</td><td class="num">{{ known(p.cost) ? (p.revenue - p.cost! | currency) : '—' }}</td><td class="num">{{ known(p.cost) && p.revenue ? pct((p.revenue - p.cost!) / p.revenue) : '—' }}</td></tr> }
        @empty { <tr><td colspan="5"><div class="empty">Nothing was sold in this period.</div></td></tr> }</tbody></table></div></section>

      <div class="grid-2-1">
        <section class="card card-flush"><div class="card-head padded"><div><h3>Coupons</h3><p class="muted">What each code brought in</p></div></div><div class="table-wrap"><table class="table"><thead><tr><th>Code</th><th class="num">Orders</th><th class="num">New customers</th><th class="num">Discount</th><th class="num">Sales</th></tr></thead><tbody>
          @for (c of d.coupons; track c.code) { <tr><td><span class="badge badge-brand mono">{{ c.code }}</span></td><td class="num">{{ c.orders }}</td><td class="num">{{ c.newCustomers }}</td><td class="num">{{ c.discount | currency }}</td><td class="num">{{ c.revenue | currency }}</td></tr> }
          @empty { <tr><td colspan="5"><div class="empty">No coupon was used in this period.</div></td></tr> }</tbody></table></div></section>
        <section class="card"><h3>Customers</h3><dl class="totals"><div><dt>Sales to new customers</dt><dd>{{ d.customers.newRevenue | currency }}</dd></div><div><dt>Sales to returning customers</dt><dd>{{ d.customers.returningRevenue | currency }}</dd></div>@if (d.otherRefunds) { <div><dt>Refunds without a return</dt><dd>−{{ d.otherRefunds | currency }}</dd></div> }</dl><p class="sub">In-store sales without a loyalty member or email can’t be matched to a customer.@if (d.otherRefunds) { Refunds without a return aren’t taken off the sales above. }</p></section>
      </div>
    } @else if (loading()) { <div class="card"><div class="skeleton sk-chart"></div></div> }
    @else { <div class="card empty"><h3>The report could not be loaded</h3><button type="button" class="btn btn-primary" (click)="load()">Try again</button></div> }`,
  styles: `
    :host { display: grid; gap: var(--s-gap); --c1: #257de0; --c2: #f47230; } :host-context([data-theme=dark]) { --c1: #338ced; --c2: #e76624; } .dates { align-items: center; } .card-head.padded { padding: 18px 20px 12px; margin: 0; }
    .keys { display: flex; gap: 16px; margin: 0; padding: 0; list-style: none; color: var(--s-text-2); font-size: 13px; } .keys i, .tip i { display: inline-block; width: 12px; height: 3px; margin-inline-end: 7px; border-radius: 2px; vertical-align: middle; } i.s1 { background: var(--c1); } i.s2 { background: var(--c2); }
    .plot { position: relative; height: 260px; margin-inline-start: 52px; } svg { width: 100%; height: 100%; overflow: visible; } .grid { stroke: var(--s-border); vector-effect: non-scaling-stroke; } .grid.zero { stroke: var(--s-border-strong); } .cursor { stroke: var(--s-muted); vector-effect: non-scaling-stroke; } .line { fill: none; stroke-width: 2; stroke-linejoin: round; vector-effect: non-scaling-stroke; } .line.s1 { stroke: var(--c1); } .line.s2 { stroke: var(--c2); }
    .y { position: absolute; right: calc(100% + 10px); transform: translateY(-50%); color: var(--s-muted); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; } .x { display: flex; justify-content: space-between; margin: 8px 0 0 52px; color: var(--s-muted); font-size: 12px; }
    .dot { position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; box-shadow: 0 0 0 2px var(--s-surface); pointer-events: none; } .tip { position: absolute; top: 8px; display: grid; gap: 4px; margin-left: 12px; padding: 10px 12px; border: 1px solid var(--s-border); border-radius: 8px; background: var(--s-surface); box-shadow: var(--s-shadow); font-size: 13px; pointer-events: none; white-space: nowrap; } .tip.left { transform: translateX(calc(-100% - 24px)); } .tip span { color: var(--s-muted); }
    details { margin-top: 14px; } summary { color: var(--s-brand); font-size: 13px; cursor: pointer; } .scroll { max-height: 320px; margin-top: 10px; overflow: auto; }`
})
export class AdminReportsComponent implements OnInit {
  private api = inject(StudioService); private toast = inject(ToastService); private locale = inject(LOCALE_ID);
  readonly code = inject(StoreSettingsService).currency;
  readonly periods = [{ days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }, { days: 365, label: '12 months' }];
  readonly today = iso(new Date()); readonly W = 1000; readonly H = 260;
  from = signal(''); to = signal(this.today); preset = signal(30); data = signal<SalesReport | null>(null); loading = signal(true); hover = signal<number | null>(null);
  private request = 0;
  profit = computed(() => { const t = this.data()?.totals; return t ? t.revenueWithCost - t.cost : 0; });
  margin = computed(() => { const t = this.data()?.totals; return t && t.revenueWithCost > 0 ? Math.round(this.profit() / t.revenueWithCost * 100) : null; });
  share = computed(() => { const c = this.data()?.customers, n = c ? c.new + c.returning : 0; return n ? Math.round(c!.returning / n * 100) : null; });
  chart = computed(() => {
    const days = this.data()?.days ?? []; if (!days.some(d => d.revenue || d.profit)) return null;
    const top = Math.max(1, ...days.map(d => Math.max(d.revenue, d.profit))), low = Math.min(0, ...days.map(d => Math.min(d.revenue, d.profit)));
    const raw = (top - low) / 4, unit = 10 ** Math.floor(Math.log10(raw)), step = unit * [1, 2, 2.5, 5, 10].find(m => m * unit >= raw)!;
    const max = Math.ceil(top / step) * step, min = Math.floor(low / step) * step;
    const x = (i: number) => days.length > 1 ? i / (days.length - 1) * this.W : this.W / 2, y = (v: number) => (max - v) / (max - min) * this.H;
    const path = (f: (d: SalesReport['days'][0]) => number) => days.length > 1 ? days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(f(d)).toFixed(1)}`).join('') : `M${this.W / 2 - 20},${y(f(days[0]))}h40`;
    const grid: { y: number; label: number }[] = []; for (let v = min; v <= max + step / 2; v += step) grid.push({ y: y(v), label: Math.round(v * 100) / 100 });
    return { grid, revenue: path(d => d.revenue), profit: path(d => d.profit), points: days.map((d, i) => ({ d, x: x(i), y1: y(d.revenue), y2: y(d.profit) })) };
  });
  point = computed(() => { const i = this.hover(); return i === null ? null : this.chart()?.points[i] ?? null; });
  ngOnInit() { this.last(30); }
  last(days: number) { this.preset.set(days); this.to.set(this.today); this.from.set(iso(new Date(Date.parse(this.today) - (days - 1) * DAY))); this.load(); }
  range(from: string, to: string) { this.from.set(from); this.to.set(to); this.preset.set(0); if (from && to && from <= to) this.load(); }
  load() {
    const id = ++this.request; this.loading.set(true); this.hover.set(null);
    this.api.sales(this.from(), this.to()).subscribe({ next: r => { if (id === this.request) { this.data.set({ ...r, days: everyDay(r) }); this.loading.set(false); } }, error: e => { if (id === this.request) { this.loading.set(false); this.toast.error(e, 'The report could not be loaded.'); } } });
  }
  move(e: PointerEvent) { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), n = this.data()!.days.length; this.hover.set(Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left) / r.width * (n - 1))))); }
  short(v: number) { return new Intl.NumberFormat(this.locale, { notation: 'compact', maximumFractionDigits: 1 }).format(v); }
  pct(v: number) { return Math.round(v * 100) + '%'; }
  known(v?: number | null) { return v !== null && v !== undefined; }
  csv() {
    const cell = (v: unknown) => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = [['Product', 'Sold', 'Sales', 'Cost', 'Profit'], ...this.data()!.products.map(p => [p.name, p.units, p.revenue, p.cost, this.known(p.cost) ? Math.round((p.revenue - p.cost!) * 100) / 100 : ''])];
    saveFile(new Blob(['\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }), `sales-${this.from()}-to-${this.to()}.csv`);
  }
}
