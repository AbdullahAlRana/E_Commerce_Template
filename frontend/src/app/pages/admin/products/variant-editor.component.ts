import { ChangeDetectionStrategy, Component, computed, effect, input, model, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Product } from '../../../core/models';
import { IconComponent } from '../ui/icon.component';

export interface VariantRow { id?: string; option1: string; option2: string; sku: string; barcode: string; priceExtra: number | null; costPrice: number | null; stockQuantity: number | null; stockWas?: number; imageUrl: string; }
export interface ProductOptions { option1Name: string; option2Name: string; variants: VariantRow[]; }

export const optionsOf = (p: Product | null, copy = false): ProductOptions | null => !p?.variants?.length ? null : {
  option1Name: p.option1Name ?? 'Option', option2Name: p.option2Name ?? '',
  variants: p.variants.map(v => ({ id: copy ? undefined : v.id, option1: v.option1, option2: v.option2, sku: copy ? '' : v.sku, barcode: copy ? '' : v.barcode ?? '', priceExtra: v.priceExtra, costPrice: v.costPrice ?? null, stockQuantity: v.stockQuantity, stockWas: copy ? undefined : v.stockQuantity, imageUrl: v.imageUrl ?? '' }))
};
export function optionsProblem(o: ProductOptions | null) {
  if (!o) return '';
  if (!o.option1Name.trim()) return 'Name the option, for example “Size”.';
  if (!o.variants.length) return 'Add at least one choice, or turn options off.';
  if (o.option2Name.trim() && o.option2Name.trim().toLowerCase() === o.option1Name.trim().toLowerCase()) return 'The two options need different names.';
  if (o.variants.some(v => v.stockQuantity === null || v.stockQuantity < 0 || !Number.isInteger(v.stockQuantity))) return 'Every choice needs a stock of 0 or more.';
  if (o.variants.some(v => (v.priceExtra ?? 0) < 0 || (v.costPrice ?? 0) < 0)) return 'Prices can’t be negative.';
  return '';
}
const list = (text: string) => { const seen = new Set<string>(); return text.split(',').map(s => s.trim().slice(0, 60)).filter(s => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase())); };

/** Sizes, colours and so on: type the choices and fill in the stock of each combination. */
@Component({
  selector: 'studio-variant-editor', standalone: true, imports: [FormsModule, IconComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (options(); as o) {
      <div class="names">
        <div class="field"><label for="v-n1">Option</label><input id="v-n1" class="input" maxlength="40" placeholder="Size" [ngModel]="o.option1Name" (ngModelChange)="set({ option1Name: $event })" /></div>
        <div class="field"><label for="v-l1">Choices <span class="optional">Separate with commas</span></label><input id="v-l1" class="input" placeholder="S, M, L" [ngModel]="text1()" (ngModelChange)="text1.set($event)" (change)="build()" (keydown.enter)="$event.preventDefault(); build()" /></div>
        <div class="field"><label for="v-n2">Second option <span class="optional">Optional</span></label><input id="v-n2" class="input" maxlength="40" placeholder="Colour" [ngModel]="o.option2Name" (ngModelChange)="set({ option2Name: $event })" (change)="build()" /></div>
        <div class="field"><label for="v-l2">Choices</label><input id="v-l2" class="input" placeholder="Black, Sand" [disabled]="!o.option2Name.trim()" [ngModel]="text2()" (ngModelChange)="text2.set($event)" (change)="build()" (keydown.enter)="$event.preventDefault(); build()" /></div>
      </div>
      @if (o.variants.length) {
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Choice</th><th>Stock</th><th>Extra price</th><th>Cost</th><th>SKU</th><th>Barcode</th>@if (photos().length) { <th>Photo</th> }<th></th></tr></thead>
          <tbody>@for (v of o.variants; track v.option1 + '|' + v.option2; let i = $index) {
            @let n = v.option1 + (v.option2 ? ' / ' + v.option2 : '');
            <tr>
              <td><strong>{{ n }}</strong></td>
              <td><input class="input input-sm n" type="number" min="0" step="1" [ngModel]="v.stockQuantity" (ngModelChange)="row(i, { stockQuantity: num($event) })" [attr.aria-label]="'Stock of ' + n" /></td>
              <td><input class="input input-sm n" type="number" min="0" step="0.01" placeholder="0" [ngModel]="v.priceExtra" (ngModelChange)="row(i, { priceExtra: num($event) })" [attr.aria-label]="'Extra price of ' + n" /></td>
              <td><input class="input input-sm n" type="number" min="0" step="0.01" placeholder="Same" [ngModel]="v.costPrice" (ngModelChange)="row(i, { costPrice: num($event) })" [attr.aria-label]="'Cost of ' + n" /></td>
              <td><input class="input input-sm t mono" maxlength="64" placeholder="Automatic" [ngModel]="v.sku" (ngModelChange)="row(i, { sku: $event })" [attr.aria-label]="'SKU of ' + n" /></td>
              <td><input class="input input-sm t mono" maxlength="64" [ngModel]="v.barcode" (ngModelChange)="row(i, { barcode: $event })" (keydown.enter)="$event.preventDefault()" [attr.aria-label]="'Barcode of ' + n" /></td>
              @if (photos().length) { <td><select class="input input-sm" [ngModel]="v.imageUrl" (ngModelChange)="row(i, { imageUrl: $event })" [attr.aria-label]="'Photo of ' + n"><option value="">Cover</option>@for (p of photos(); track p) { <option [value]="p">Photo {{ $index + 1 }}</option> }</select></td> }
              <td><button type="button" class="icon-btn danger" (click)="remove(i)" [attr.aria-label]="'Remove ' + n" title="We don’t have this one"><s-icon name="trash" [size]="15" /></button></td>
            </tr> }</tbody>
        </table></div>
        <p class="field-hint">{{ total() }} in stock altogether. The extra price is added to the product’s price.</p>
      }
      @if (showProblem() && problem()) { <span class="field-error" role="alert">{{ problem() }}</span> }
    }`,
  styles: `.names { display: grid; grid-template-columns: 1fr 2fr; gap: 12px 14px; margin-bottom: 14px; } .n { width: 88px; } .t { width: 130px; } td { padding: 7px 8px !important; } @media (max-width: 560px) { .names { grid-template-columns: 1fr; } }`
})
export class VariantEditorComponent {
  options = model.required<ProductOptions | null>();
  photos = input<string[]>([]);
  showProblem = input(false);
  text1 = signal(''); text2 = signal('');
  problem = computed(() => optionsProblem(this.options()));
  total = computed(() => this.options()?.variants.reduce((n, v) => n + (v.stockQuantity ?? 0), 0) ?? 0);
  /** The list this component made last, to tell its own changes from another product being opened. */
  private mine: ProductOptions | null = null;
  constructor() { effect(() => { const o = this.options(); untracked(() => { if (o === this.mine) return; this.mine = o; const u = (f: (v: VariantRow) => string) => [...new Set(o?.variants.map(f).filter(Boolean))].join(', '); this.text1.set(u(v => v.option1)); this.text2.set(u(v => v.option2)); }); }); }

  num(v: unknown) { return v === '' || v === null || v === undefined || Number.isNaN(+v) ? null : +v; }
  set(change: Partial<ProductOptions>) { const o = { ...this.options()!, ...change }; this.mine = o; this.options.set(o); }
  row(i: number, change: Partial<VariantRow>) { this.set({ variants: this.options()!.variants.map((v, k) => k === i ? { ...v, ...change } : v) }); }
  remove(i: number) { this.set({ variants: this.options()!.variants.filter((_, k) => k !== i) }); }

  /** Keeps what is filled in, drops choices that were deleted, and adds rows only for new choices (so removed combinations stay removed). */
  build() {
    const o = this.options()!, a = list(this.text1()), b = o.option2Name.trim() ? list(this.text2()) : [];
    const same = (x: string, y: string) => x.toLowerCase() === y.toLowerCase(), has = (l: string[], x: string) => l.find(y => same(x, y));
    const old = o.variants, had1 = new Set(old.map(v => v.option1.toLowerCase())), had2 = new Set(old.map(v => v.option2.toLowerCase()));
    const seconds = b.length ? b : [''];
    // Gaining or losing the second option keeps each row's stock on the first of the new choices.
    const kept = new Map<string, VariantRow>();
    for (const v of old) {
      const one = has(a, v.option1), two = b.length ? (v.option2 ? has(b, v.option2) : b[0]) : '';
      if (one !== undefined && two !== undefined && !kept.has(`${one}|${two}`)) kept.set(`${one}|${two}`, { ...v, option1: one, option2: two });
    }
    const rows = a.flatMap(one => seconds.flatMap(two => {
      const v = kept.get(`${one}|${two}`); if (v) return [v];
      return had1.has(one.toLowerCase()) && had2.has(two.toLowerCase()) ? [] : [{ option1: one, option2: two, sku: '', barcode: '', priceExtra: null, costPrice: null, stockQuantity: 0, imageUrl: '' }];
    }));
    this.set({ variants: rows.slice(0, 200) });
  }
}
