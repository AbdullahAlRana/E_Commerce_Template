import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ImportResult, StudioService } from '../../../core/services/studio.service';
import { saveFile } from '../../../shared/save-file';
import { DrawerComponent } from '../ui/drawer.component';
import { ToastService } from '../ui/feedback';
import { IconComponent } from '../ui/icon.component';

/** Adds and changes many products from a spreadsheet: check first, then apply. */
@Component({
  selector: 'studio-product-import', standalone: true, imports: [FormsModule, DrawerComponent, IconComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <studio-drawer [open]="open()" eyebrow="Products" title="Import from a spreadsheet" (closed)="close()">
      <section class="panel">
        <h3>1. Prepare the file</h3>
        <p class="muted">Save your spreadsheet as CSV. Products are matched by SKU: known ones are changed, new ones are added. Columns you leave out stay as they are, so a file with only SKU and Stock changes nothing but the stock.</p>
        <div class="panel-actions"><button type="button" class="btn btn-sm btn-ghost" (click)="example()"><s-icon name="arrowDown" [size]="14" />Download an example</button></div>
      </section>
      <section class="panel">
        <h3>2. Choose the file</h3>
        <input class="input" type="file" accept=".csv,text/csv" (change)="choose($any($event.target))" [disabled]="busy()" aria-label="CSV file" />
        <label class="toggle-row"><span><strong>Create missing categories and brands</strong><small>Otherwise lines naming an unknown one are reported.</small></span><input type="checkbox" class="check" [ngModel]="create()" (ngModelChange)="create.set($event); check()" /></label>
      </section>
      @if (busy()) { <p class="muted" role="status"><span class="spinner dark"></span> {{ applying() ? 'Importing…' : 'Checking the file…' }}</p> }
      @if (result(); as r) {
        <section class="panel" role="status">
          <h3>{{ r.applied ? 'Done' : r.problems.length ? 'Fix these first' : 'Ready to import' }}</h3>
          <div class="mini-stats"><div><span>New</span><strong>{{ r.created }}</strong></div><div><span>Changed</span><strong>{{ r.updated }}</strong></div><div><span>Unchanged</span><strong>{{ r.unchanged }}</strong></div></div>
          @if (r.newCategories.length) { <p class="sub" style="margin-top:10px">New categories: {{ r.newCategories.join(', ') }}</p> }
          @if (r.newBrands.length) { <p class="sub">New brands: {{ r.newBrands.join(', ') }}</p> }
          @if (r.problems.length) { <ul class="line-items">@for (p of r.problems; track $index) { <li><span class="line-main"><strong>{{ p.line ? 'Line ' + p.line : p.sku }}@if (p.line && p.sku) { · {{ p.sku }} }</strong><span class="sub">{{ p.message }}</span></span></li> }</ul> }
        </section>
      }
      <div drawer-footer class="drawer-actions">
        <button type="button" class="btn btn-ghost" (click)="close()">{{ result()?.applied ? 'Close' : 'Cancel' }}</button><span class="spacer"></span>
        @if (!result()?.applied) { <button type="button" class="btn btn-primary" [disabled]="busy() || !result() || !!result()!.problems.length || !(result()!.created + result()!.updated)" (click)="run(true)">Import {{ result() ? result()!.created + result()!.updated : '' }} products</button> }
      </div>
    </studio-drawer>`
})
export class ProductImportComponent {
  open = input(false); closed = output<void>(); imported = output<void>();
  private api = inject(StudioService); private toast = inject(ToastService);
  private file: File | null = null;
  create = signal(true); busy = signal(false); applying = signal(false); result = signal<ImportResult | null>(null);
  choose(i: HTMLInputElement) { this.file = i.files?.[0] ?? null; this.result.set(null); this.check(); }
  check() { if (this.file) this.run(false); }
  run(apply: boolean) {
    this.busy.set(true); this.applying.set(apply);
    this.api.importProducts(this.file!, apply, this.create()).subscribe({
      next: r => { this.busy.set(false); this.result.set(r); if (r.applied) { this.toast.success(`${r.created} added, ${r.updated} changed.`); this.imported.emit(); } else if (apply && r.created + r.updated) this.imported.emit(); },
      error: e => { this.busy.set(false); this.result.set(null); this.toast.error(e, 'The file could not be read. Choose it again if you changed it.'); }
    });
  }
  close() { if (this.busy() && this.applying()) return; this.result.set(null); this.file = null; this.closed.emit(); }
  example() {
    saveFile(new Blob(['\uFEFFSKU,Name,Category,Brand,Price,Sale price,Cost,Stock,Live,Option 1 name,Option 1,Option 2 name,Option 2,Extra price,Description\r\nMUG-01,Stoneware mug,Home > Kitchen,Everyday,12.50,,5,40,yes,,,,,,A mug for slow mornings\r\nTEE-01,Cotton T-shirt,Clothing,Everyday,20,,8,10,yes,Size,S,Colour,Black,,Soft and heavy\r\nTEE-01,,,,,,,12,,,M,,Black,,\r\nTEE-01,,,,,,,6,,,L,,Black,2,\r\n'], { type: 'text/csv' }), 'products-example.csv');
  }
}
