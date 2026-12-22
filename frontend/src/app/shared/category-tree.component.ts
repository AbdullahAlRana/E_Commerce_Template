import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CategoryLinkPipe } from './category-link';
import { CategoryNode } from '../core/models';

/** Collapsible category tree for the storefront filter sidebar. The branch holding the selection opens automatically. */
@Component({
  selector: 'app-category-tree',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="ctree" role="tree" aria-label="Categories">
      <li role="treeitem" [attr.aria-selected]="!selected()">
        <a class="row" [class.on]="!selected()" routerLink="/products" [queryParams]="{ page: null }" queryParamsHandling="merge" (click)="pick.emit()"><span class="caret-space"></span><span class="label">All categories</span></a>
      </li>
      <ng-container *ngTemplateOutlet="branch; context: { $implicit: nodes() }" />
    </ul>
    <ng-template #branch let-list>
      @for (n of list; track n.id) {
        <li role="treeitem" [attr.aria-expanded]="n.children.length ? isOpen(n.id) : null" [attr.aria-selected]="selected() === n.id">
          <div class="row-wrap" [style.--indent]="(n.depth - 1)">
            @if (n.children.length) {
              <button type="button" class="caret" [class.open]="isOpen(n.id)" (click)="toggle(n.id)" [attr.aria-label]="(isOpen(n.id) ? 'Collapse ' : 'Expand ') + n.name">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>
              </button>
            } @else { <span class="caret-space"></span> }
            <a class="row" [class.on]="selected() === n.id" [routerLink]="n.id | categoryLink:n.name" [queryParams]="{ page: null }" queryParamsHandling="merge" (click)="pick.emit()">
              <span class="label">{{ n.name }}</span><span class="count">{{ n.totalProductCount }}</span>
            </a>
          </div>
          @if (n.children.length && isOpen(n.id)) {
            <ul role="group"><ng-container *ngTemplateOutlet="branch; context: { $implicit: n.children }" /></ul>
          }
        </li>
      }
    </ng-template>`,
  imports: [NgTemplateOutlet, RouterLink, CategoryLinkPipe],
  styles: [`
    ul { list-style: none; margin: 0; padding: 0; }
    .row-wrap { display: flex; align-items: center; padding-left: calc(var(--indent, 0) * 14px); }
    .caret, .caret-space { flex: none; width: 22px; height: 30px; }
    .caret { display: grid; place-items: center; border: 0; background: none; color: var(--muted); border-radius: 6px; }
    .caret:hover { background: #f0f1ec; color: var(--ink); }
    .caret svg { transition: transform .15s; }
    .caret.open svg { transform: rotate(90deg); }
    .row { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 8px; border: 0; border-radius: 7px; background: none; color: #4b5149; font-size: 13px; text-align: left; }
    .row:hover { background: #f0f1ec; color: var(--ink); }
    .row.on { background: var(--accent); color: var(--brand-dark); font-weight: 650; }
    .label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .count { color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
    .ctree > li:first-child .row { padding-left: 8px; }
  `]
})
export class CategoryTreeComponent {
  nodes = input<CategoryNode[]>([]);
  selected = input<string>('');
  pick = output<void>();
  private open = signal<Set<string>>(new Set());
  private parents = computed(() => {
    const map = new Map<string, string | undefined>();
    const walk = (list: CategoryNode[]) => list.forEach(n => { map.set(n.id, n.parentCategoryId); walk(n.children); });
    walk(this.nodes());
    return map;
  });

  constructor() {
    // Expand the path down to the selected category.
    effect(() => {
      const sel = this.selected(); const parents = this.parents();
      if (!sel) return;
      // Read the open set untracked: tracking it would re-run this effect on its own write, forever.
      untracked(() => {
        const next = new Set(this.open());
        for (let p = parents.get(sel); p; p = parents.get(p)) next.add(p);
        next.add(sel);
        this.open.set(next);
      });
    });
  }
  isOpen(id: string) { return this.open().has(id); }
  toggle(id: string) { const s = new Set(this.open()); s.has(id) ? s.delete(id) : s.add(id); this.open.set(s); }
}

