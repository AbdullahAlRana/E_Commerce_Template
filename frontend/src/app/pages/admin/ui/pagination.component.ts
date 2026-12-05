import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent } from './icon.component';

@Component({
  selector: 'studio-pagination',
  standalone: true,
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pager">
      <span class="pager-summary">
        @if (total() > 0) { Showing <strong>{{ from() }}–{{ to() }}</strong> of <strong>{{ total() }}</strong> } @else { No results }
      </span>
      <div class="pager-controls">
        <label class="pager-size">Rows
          <select class="input input-sm" [ngModel]="pageSize()" (ngModelChange)="pageSizeChange.emit(+$event)">
            @for (s of sizes; track s) { <option [ngValue]="s">{{ s }}</option> }
          </select>
        </label>
        <button type="button" class="icon-btn" aria-label="Previous page" [disabled]="page() <= 1" (click)="pageChange.emit(page() - 1)"><s-icon name="chevronLeft" /></button>
        @for (p of pages(); track $index) {
          @if (p === 0) { <span class="pager-gap">…</span> }
          @else { <button type="button" class="pager-num" [class.active]="p === page()" [attr.aria-current]="p === page() ? 'page' : null" (click)="pageChange.emit(p)">{{ p }}</button> }
        }
        <button type="button" class="icon-btn" aria-label="Next page" [disabled]="page() >= totalPages()" (click)="pageChange.emit(page() + 1)"><s-icon name="chevronRight" /></button>
      </div>
    </div>`
})
export class PaginationComponent {
  page = input(1);
  pageSize = input(20);
  total = input(0);
  pageChange = output<number>();
  pageSizeChange = output<number>();
  readonly sizes = [10, 20, 50, 100];
  totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  from = computed(() => this.total() ? (this.page() - 1) * this.pageSize() + 1 : 0);
  to = computed(() => Math.min(this.total(), this.page() * this.pageSize()));
  /** Page numbers with 0 standing for a gap, e.g. 1 … 4 5 6 … 12 */
  pages = computed(() => {
    const n = this.totalPages(), c = this.page();
    if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1);
    const set = [1, n, c - 1, c, c + 1].filter(p => p >= 1 && p <= n);
    const sorted = [...new Set(set)].sort((a, b) => a - b);
    const out: number[] = [];
    sorted.forEach((p, i) => { if (i && p - sorted[i - 1] > 1) out.push(0); out.push(p); });
    return out;
  });
}
