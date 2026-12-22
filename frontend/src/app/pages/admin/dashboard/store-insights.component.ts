import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { catchError, filter, of, switchMap, timer } from 'rxjs';
import { ProductInsightsService, RankedProduct, StoreInsights } from '../../../core/services/product-insights.service';
import { IconComponent } from '../ui/icon.component';

const n = (count: number, one: string, many = one + 's') => `${count.toLocaleString()} ${count === 1 ? one : many}`;

/** What shoppers are looking at, adding to their bags and ordering. */
@Component({
  selector: 'app-store-insights',
  standalone: true,
  imports: [DecimalPipe, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card" aria-labelledby="si-title">
      <div class="card-head">
        <div><h3 id="si-title">Product activity</h3><p class="muted">What shoppers look at, add and order. Staff visits aren’t counted.</p></div>
        <div class="segmented" role="group" aria-label="Period">
          @for (p of periods; track p.days) { <button type="button" [class.active]="days() === p.days" [attr.aria-pressed]="days() === p.days" (click)="days.set(p.days)">{{ p.label }}</button> }
        </div>
      </div>
      @if (data(); as d) {
        <div class="mini-stats">
          <div><span>Viewing products now</span><strong>{{ d.viewersNow | number }}</strong></div>
          <div><span>Product page visits</span><strong>{{ d.visits | number }}</strong></div>
          <div><span>Added to bag</span><strong>{{ d.cartAdds | number }}</strong></div>
          <div><span>Units ordered</span><strong>{{ d.unitsOrdered | number }}</strong></div>
        </div>
        <div class="lists">
          @for (l of lists(); track l.title) {
            <div class="list">
              <h4><s-icon [name]="l.icon" [size]="15" />{{ l.title }}</h4><p class="sub">{{ l.note }}</p>
              <ol class="mini-list">
                @for (p of l.items; track p.productId) {
                  <li>
                    <span class="thumb thumb-sm">@if (p.imageUrl) { <img [src]="p.imageUrl" alt="" loading="lazy" /> } @else { <s-icon name="image" [size]="15" /> }</span>
                    <span class="mini-main">
                      <a [routerLink]="['/products', p.slug]"><strong>{{ p.name }}</strong></a>
                      <span class="sub">{{ l.detail(p) }}@if (p.stockQuantity <= 0) { · out of stock }</span>
                      <span class="bar"><i [style.width.%]="p.value / l.max * 100"></i></span>
                    </span>
                    <span class="val">{{ p.value | number }}</span>
                  </li>
                } @empty { <li class="mini-empty">{{ l.empty }}</li> }
              </ol>
            </div>
          }
        </div>
      } @else if (failed()) { <p class="muted">Product activity couldn’t be loaded. Trying again shortly.</p> }
      @else { <div class="skeleton sk-chart"></div> }
    </section>`,
  styles: [`
    :host{display:block}.card-head{flex-wrap:wrap}
    .lists{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px;margin-top:20px}
    h4{display:flex;align-items:center;gap:7px;margin:0;font-size:13.5px;font-weight:650}.list>.sub{margin:2px 0 10px}
    .mini-main a{color:inherit;text-decoration:none}.mini-main a:hover strong{text-decoration:underline}
    .bar{display:block;margin-top:5px}.bar i{background:var(--s-brand)!important}.val{font-size:15px;font-weight:700;align-self:flex-start}
    @media(max-width:1280px){.lists{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:640px){.lists{grid-template-columns:minmax(0,1fr)}}
  `]
})
export class StoreInsightsComponent {
  private api = inject(ProductInsightsService);
  readonly periods = [{ days: 1, label: '24 hours' }, { days: 7, label: '7 days' }, { days: 30, label: '30 days' }];
  days = signal(7);
  data = signal<StoreInsights | null>(null);
  failed = signal(false);

  lists = computed(() => {
    const d = this.data(); if (!d) return [];
    const list = (title: string, icon: string, note: string, items: RankedProduct[], detail: (p: RankedProduct) => string, empty: string) =>
      ({ title, icon, note, items, detail, empty, max: Math.max(1, ...items.map(i => i.value)) });
    return [
      list('Popular right now', 'trendUp', 'People viewing, updated live', d.popularNow, p => `${n(p.detail, 'visit')} in the last hour`, 'No one has viewed a product in the last hour.'),
      list('Most noticed', 'eye', 'By page visits', d.mostNoticed, p => n(p.detail, 'visitor'), 'No visits in this period.'),
      list('Most added to bag', 'cart', 'By times added', d.mostAdded, p => n(p.detail, 'unit'), 'Nothing added in this period.'),
      list('Most ordered', 'receipt', 'By units, online and in store', d.mostOrdered, p => `in ${n(p.detail, 'order')}`, 'No orders in this period.')
    ];
  });

  constructor() {
    effect(onCleanup => {
      const days = this.days();
      const sub = timer(0, 30_000).pipe(
        filter(i => i === 0 || !document.hidden),
        switchMap(() => this.api.store(days).pipe(catchError(() => of(null))))
      ).subscribe(r => { if (r) this.data.set(r); this.failed.set(!r); });
      onCleanup(() => sub.unsubscribe());
    });
  }
}
