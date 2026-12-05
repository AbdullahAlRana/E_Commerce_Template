import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Crumb, SeoService } from './seo.service';

/**
 * Storefront breadcrumb trail. The first item is always Home; the last item is the current page.
 * Long trails collapse their middle on small screens.
 */
@Component({
  selector: 'app-breadcrumbs',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="crumbs" aria-label="Breadcrumb">
      <ol>
        @for (c of trail(); track $index; let last = $last; let first = $first) {
          <li [class.mid]="!first && !last && trail().length > 3">
            @if (!last && c.link) { <a [routerLink]="c.link" [queryParams]="c.queryParams">{{ c.label }}</a> }
            @else { <span [attr.aria-current]="last ? 'page' : null">{{ c.label }}</span> }
          </li>
        }
      </ol>
    </nav>`,
  styles: [`
    .crumbs { margin: 0 0 18px; font-size: 12.5px; color: var(--muted, #73796f); }
    ol { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 0; padding: 0; list-style: none; }
    li { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
    li + li::before { content: ""; width: 5px; height: 5px; margin: 0 6px 0 2px; border-top: 1.5px solid currentColor; border-right: 1.5px solid currentColor; transform: rotate(45deg); opacity: .55; }
    a { color: inherit; text-decoration: none; border-radius: 4px; transition: color .15s; }
    a:hover { color: var(--brand, #48634d); text-decoration: underline; text-underline-offset: 3px; }
    span[aria-current] { color: var(--ink, #20251f); font-weight: 600; max-width: 42ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    @media (max-width: 600px) { li.mid { display: none; } li.mid + li:not(.mid)::before { content: "… ›"; width: auto; height: auto; border: 0; transform: none; margin: 0 4px; } }
  `]
})
export class BreadcrumbsComponent {
  /** Items after Home. */
  items = input.required<Crumb[]>();
  private seo = inject(SeoService);
  trail = () => [{ label: 'Home', link: '/' } as Crumb, ...this.items()];
  constructor() { effect(() => this.seo.breadcrumbs(this.trail())); }
}
