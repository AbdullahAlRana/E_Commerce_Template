import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ReviewService, ToReview } from '../core/services/review.service';

/** Delivered products without a review. Choosing a star opens the product with that rating filled in. */
@Component({
  selector: 'app-to-review',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown().length) {
      <section class="card section-card no-print">
        <h2>How was it?</h2><p class="section-lead">Tap a star to rate what you received. It helps other shoppers choose.</p>
        <ul>
          @for (i of shown(); track i.productId) {
            <li><span class="pic">@if (i.productImage) { <img [src]="i.productImage" alt="" (error)="$any($event.target).remove()" /> }</span><strong>{{ i.productName }}</strong>
              <span class="stars">@for (s of [1, 2, 3, 4, 5]; track s) { <a [routerLink]="['/products', i.productSlug]" [queryParams]="{ rate: s }" fragment="reviews" [attr.aria-label]="'Rate ' + i.productName + ' ' + s + ' out of 5'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17.1l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z"/></svg></a> }</span></li>
          }
        </ul>
      </section>
    }`,
  styles: [`
    ul { margin: 0; padding: 0; list-style: none; } li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; padding: 8px 0; } strong { flex: 1; min-width: 140px; font-weight: 600; }
    .pic { width: 48px; height: 48px; overflow: hidden; border-radius: 10px; background: #e6eae0; } img { width: 100%; height: 100%; object-fit: cover; }
    .stars { display: flex; } a { display: grid; place-items: center; width: 40px; height: 44px; } svg { width: 26px; height: 26px; fill: #c3ccbd; }
    .stars:hover svg, .stars:focus-within svg { fill: #c08a2b; } a:hover ~ a svg, a:focus ~ a svg { fill: #c3ccbd; }
  `]
})
export class ToReviewComponent {
  /** Only these products, for one order. */
  readonly only = input<string[] | null>(null);
  private items = signal<ToReview[]>([]);
  readonly shown = computed(() => { const o = this.only(); return (o ? this.items().filter(i => o.includes(i.productId)) : this.items()).slice(0, o ? 12 : 3); });
  constructor() { inject(ReviewService).toReview().subscribe({ next: l => this.items.set(l), error: () => undefined }); }
}
