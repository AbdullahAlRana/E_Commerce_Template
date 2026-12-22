import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { catchError, of, switchMap } from 'rxjs';
import { ProductInsights, ProductInsightsService } from '../../core/services/product-insights.service';

/** Visits, bag adds and orders for one product. Shown to administrators only; the API enforces that too. */
@Component({
  selector: 'app-product-insights',
  standalone: true,
  imports: [DecimalPipe, DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ins" aria-labelledby="ins-title">
      <header><h2 id="ins-title">Product insights</h2><span>Only administrators see this</span><a routerLink="/admin">All products in Studio →</a></header>
      @if (data(); as d) {
        <dl>
          <div><dt>Viewing now</dt><dd>{{ viewers() ?? d.viewersNow | number }}</dd><small>shoppers, not staff</small></div>
          <div><dt>Visits, 30 days</dt><dd>{{ d.visits30d | number }}</dd><small>{{ d.visits24h | number }} in 24 hours · {{ d.visits7d | number }} in 7 days</small></div>
          <div><dt>Added to bag, 30 days</dt><dd>{{ d.cartAdds30d | number }}</dd><small>{{ d.visits30d ? (d.cartAdds30d / d.visits30d * 100 | number:'1.0-1') + ' per 100 visits' : 'No visits yet' }}</small></div>
          <div><dt>Units ordered, 30 days</dt><dd>{{ d.unitsOrdered30d | number }}</dd><small>in {{ d.orders30d | number }} {{ d.orders30d === 1 ? 'order' : 'orders' }}, online and in store</small></div>
          <div><dt>On wishlists</dt><dd>{{ d.wishlistSaves | number }}</dd><small>right now</small></div>
        </dl>
        <div class="days">
          <p>@if (hovered(); as h) { <strong>{{ h.visits | number }} {{ h.visits === 1 ? 'visit' : 'visits' }}</strong> on {{ h.date | date:'EEE, MMM d':'UTC' }} } @else { Visits per day, last 30 days }</p>
          <div class="plot" role="img" [attr.aria-label]="'Visits per day over the last 30 days. Busiest day: ' + max() + ' visits.'" (mouseleave)="hover.set(null)">
            @for (p of d.daily; track p.date; let i = $index) { <span [class.on]="hover() === i" (mouseenter)="hover.set(i)" (click)="hover.set(i)"><i [style.height.%]="max() ? p.visits / max() * 100 : 0"></i></span> }
          </div>
          <div class="axis"><span>{{ d.daily[0].date | date:'MMM d':'UTC' }}</span><span>Today</span></div>
        </div>
      } @else if (failed()) { <p class="note">Insights couldn’t be loaded. Trying again in a minute.</p> }
      @else { <p class="note">Loading insights…</p> }
    </section>`,
  styles: [`
    .ins{padding:16px 18px;border:1px solid #d9e1d6;border-radius:14px;background:#fff;color:#1b201c}
    header{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:12px}h2{margin:0;font:inherit;font-size:15px;font-weight:700}
    header span,small,.note{color:#5f685f;font-size:12px}header a{margin-inline-start:auto;font-size:12.5px;font-weight:600;color:var(--brand-dark)}
    dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px 20px;margin:0}
    dt{font-size:12.5px;color:#4a524b}dd{margin:2px 0;font-size:24px;font-weight:700;letter-spacing:-.02em}small{display:block;line-height:1.35}
    .days{margin-top:16px;padding-top:12px;border-top:1px solid #e8ece6}.days p{margin:0 0 8px;font-size:12.5px;color:#4a524b}
    .plot{display:flex;height:64px;border-bottom:1px solid #d0d6ce}.plot span{flex:1;display:flex;align-items:flex-end;padding:0 1px;min-width:0}
    .plot i{display:block;width:100%;max-width:22px;margin:0 auto;border-radius:4px 4px 0 0;background:var(--brand)}.plot span.on{background:#eef3ec}
    .axis{display:flex;justify-content:space-between;margin-top:4px;font-size:11.5px;color:#5f685f}.note{margin:0}
  `]
})
export class ProductInsightsComponent {
  private api = inject(ProductInsightsService);
  readonly productId = input.required<string>();
  /** The live number the page already has, so both places on the page always agree. */
  readonly viewers = input<number | null>(null);
  data = signal<ProductInsights | null>(null);
  failed = signal(false);
  hover = signal<number | null>(null);
  hovered = computed(() => { const i = this.hover(); return i === null ? null : this.data()?.daily[i] ?? null; });
  max = computed(() => Math.max(0, ...(this.data()?.daily ?? []).map(d => d.visits)));

  constructor() {
    effect(onCleanup => {
      const id = this.productId();
      const sub = this.api.every(60_000).pipe(switchMap(() => this.api.product(id).pipe(catchError(() => of(null)))))
        .subscribe(r => { if (r) this.data.set(r); this.failed.set(!r); });
      onCleanup(() => { sub.unsubscribe(); this.data.set(null); this.hover.set(null); });
    });
  }
}
