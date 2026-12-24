import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProductService } from '../../../core/services/product.service';
import { Product, ProductVariant } from '../../../core/models';
import { IconComponent } from './icon.component';
import { debounce } from './labels';

export interface Picked { productId: string; variantId: string | null; name: string; stock: number; cost: number | null; }

/** Finds a product, and one of its options when it has any. */
@Component({
  selector: 'studio-product-picker', standalone: true, imports: [FormsModule, IconComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label class="search-field"><s-icon name="search" [size]="16" /><input type="search" [placeholder]="placeholder()" [ngModel]="text()" (ngModelChange)="type($event)" [ngModelOptions]="{ standalone: true }" aria-label="Find a product" (keydown.enter)="$event.preventDefault()" /></label>
    @if (text().trim()) {
      <ul>
        @for (p of found(); track p.id) {
          @if (p.variants?.length) { <li class="group"><strong>{{ p.name }}</strong><div>@for (v of p.variants; track v.id) { <button type="button" (click)="pick(p, v)">{{ v.name }}<small>{{ v.stockQuantity }}</small></button> }</div></li> }
          @else { <li><button type="button" class="row" (click)="pick(p)"><strong>{{ p.name }}</strong><small>{{ p.sku }} · {{ p.stockQuantity }} in stock</small></button></li> }
        } @empty { <li class="none">{{ busy() ? 'Searching…' : 'No product matches.' }}</li> }
      </ul>
    }`,
  styles: `
    :host { display: block; } .search-field { max-width: none; } ul { display: grid; gap: 2px; max-height: 300px; margin: 6px 0 0; padding: 6px; overflow: auto; list-style: none; border: 1px solid var(--s-border); border-radius: var(--s-radius-sm); background: var(--s-surface); }
    button { border: 0; border-radius: 6px; background: none; color: inherit; text-align: start; font: inherit; cursor: pointer; } button:hover { background: var(--s-hover); }
    .row { display: flex; justify-content: space-between; gap: 12px; width: 100%; padding: 9px 10px; } small { color: var(--s-muted); } .group { padding: 9px 10px; } .group div { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; } .group button { padding: 5px 10px; border: 1px solid var(--s-border); } .group small { margin-inline-start: 6px; } .none { padding: 9px 10px; color: var(--s-muted); }`
})
export class ProductPickerComponent {
  placeholder = input('Search by name or SKU');
  picked = output<Picked>();
  private api = inject(ProductService);
  text = signal(''); found = signal<Product[]>([]); busy = signal(false);
  private search = debounce(() => { const q = this.text().trim(); if (!q) return; this.api.getAll({ search: q, pageSize: 8 }).subscribe({ next: r => { if (q === this.text().trim()) { this.found.set(r.items); this.busy.set(false); } }, error: () => this.busy.set(false) }); }, 250);
  type(v: string) { this.text.set(v); this.busy.set(true); this.search(); }
  pick(p: Product, v?: ProductVariant) {
    this.picked.emit({ productId: p.id, variantId: v?.id ?? null, name: v ? `${p.name} (${v.name})` : p.name, stock: v?.stockQuantity ?? p.stockQuantity, cost: v?.costPrice ?? p.costPrice ?? null });
    this.text.set(''); this.found.set([]);
  }
}
