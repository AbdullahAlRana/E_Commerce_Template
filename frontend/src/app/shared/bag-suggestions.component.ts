import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Product } from '../core/models';
import { CartService } from '../core/services/cart.service';
import { LiveService } from '../core/services/live.service';
import { ProductService } from '../core/services/product.service';
import { PhotoDirective } from './photo.directive';
import { ProductTileComponent } from './product-tile.component';

/** Products other shoppers bought with these ones, or similar products when there are too few orders to tell. */
@Component({
  selector: 'app-bag-suggestions',
  standalone: true,
  imports: [CurrencyPipe, PhotoDirective, RouterLink, ProductTileComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (products().length && (!onlyReal() || together())) {
      <section [class.compact]="compact()" [attr.aria-label]="title()">
        <h2>{{ title() }}</h2>
        @if (compact()) {
          <ul>
            @for (p of products(); track p.id) {
              <li><a [routerLink]="['/products', p.slug]" (click)="leave.emit()"><span class="pic">@if (p.primaryImageUrl) { <img [photo]="p.primaryImageUrl" sizes="54px" alt="" loading="lazy" (error)="$any($event.target).remove()" /> }</span><span class="t"><strong>{{ p.name }}</strong>{{ p.effectivePrice | currency }}</span></a>
                @if (p.variants?.length) { <a class="pick" [routerLink]="['/products', p.slug]" (click)="leave.emit()" [attr.aria-label]="'Choose an option of ' + p.name">Choose</a> } @else {
                <button type="button" (click)="add(p)" [disabled]="busy() === p.id" [attr.aria-label]="'Add ' + p.name + ' to bag'">{{ busy() === p.id ? '…' : 'Add' }}</button> }</li>
            }
          </ul>
          @if (error()) { <p role="alert">{{ error() }}</p> }
        } @else { <ul class="tiles">@for (p of products(); track p.id) { <li><app-product-tile [product]="p" /></li> }</ul> }
      </section>
    }`,
  styles: [`
    h2 { margin: 0 0 20px; } ul { margin: 0; padding: 0; list-style: none; } .tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 26px 20px; }
    section:not(.compact) { padding-top: 64px; }
    .compact { padding: 18px 0 8px; } .compact h2 { margin-bottom: 10px; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
    .compact li { display: flex; align-items: center; gap: 12px; padding: 7px 0; } a { flex: 1; display: flex; align-items: center; gap: 12px; min-width: 0; }
    .pic { flex: none; width: 54px; height: 54px; overflow: hidden; border-radius: 12px; background: #e6eae0; } .pic img { width: 100%; height: 100%; object-fit: cover; }
    .t { min-width: 0; font-size: 14px; color: #4a524b; } .t strong { display: block; overflow: hidden; color: var(--ink); font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
    a.pick { justify-content: center; } button, a.pick { flex: none; min-width: 66px; min-height: 40px; border: 1px solid #c9d1c4; border-radius: 99px; background: #fff; color: var(--ink); font-size: 14px; font-weight: 650; } button:hover, a.pick:hover { border-color: var(--brand); color: var(--brand-dark); }
    p { margin: 6px 0 0; color: var(--danger); font-size: 13.5px; }
    @media (max-width: 860px) { .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `]
})
export class BagSuggestionsComponent {
  private api = inject(ProductService);
  private cart = inject(CartService);
  private live = inject(LiveService);
  readonly productIds = input.required<string[]>();
  /** Short rows for the bag drawer. */
  readonly compact = input(false);
  /** Leave the section out unless the suggestions come from real orders. */
  readonly onlyReal = input(false);
  readonly leave = output<void>();
  private found = signal<Product[]>([]);
  readonly together = signal(false);
  readonly products = computed(() => this.found().filter(p => !this.productIds().includes(p.id)).map(p => this.live.current(p)).filter(p => p.stockQuantity > 0).slice(0, this.compact() ? 3 : 4));
  readonly title = computed(() => this.together() ? 'Often bought together' : 'You might also like');
  readonly busy = signal('');
  readonly error = signal('');
  /** Same products in another order or quantity: nothing new to ask for. */
  private key = computed(() => [...new Set(this.productIds())].sort().join());

  constructor() {
    effect(onCleanup => {
      const ids = this.key();
      if (!ids) { this.found.set([]); return; }
      const sub = this.api.boughtTogether(ids.split(','), 8).subscribe({ next: r => { this.together.set(r.boughtTogether); this.found.set(r.products); }, error: () => undefined });
      onCleanup(() => sub.unsubscribe());
    });
  }
  add(p: Product) {
    this.busy.set(p.id); this.error.set('');
    this.cart.add(p.id, 1).subscribe({ next: () => this.busy.set(''), error: e => { this.busy.set(''); this.error.set(e?.error?.message || e?.message || 'We couldn’t add this item.'); } });
  }
}
