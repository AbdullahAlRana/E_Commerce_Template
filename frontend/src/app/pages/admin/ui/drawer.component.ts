import { ChangeDetectionStrategy, Component, ElementRef, effect, input, output, viewChild } from '@angular/core';
import { IconComponent } from './icon.component';

/** Right-hand slide-over panel used for create/edit forms and record details. */
@Component({
  selector: 'studio-drawer',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div class="drawer-backdrop-s" (click)="closed.emit()"></div>
      <aside #panel class="drawer-s" [class.drawer-wide]="wide()" role="dialog" aria-modal="true" [attr.aria-label]="title()" tabindex="-1"
             (keydown.escape)="closed.emit()" (keydown)="trap($event)">
        <header class="drawer-s-head">
          <div>
            @if (eyebrow()) { <span class="drawer-s-eyebrow">{{ eyebrow() }}</span> }
            <h2>{{ title() }}</h2>
          </div>
          <button type="button" class="icon-btn" aria-label="Close panel" (click)="closed.emit()"><s-icon name="close" /></button>
        </header>
        <div class="drawer-s-body"><ng-content /></div>
        <footer class="drawer-s-foot"><ng-content select="[drawer-footer]" /></footer>
      </aside>
    }`
})
export class DrawerComponent {
  open = input(false);
  title = input('');
  eyebrow = input('');
  wide = input(false);
  closed = output<void>();
  private panel = viewChild<ElementRef<HTMLElement>>('panel');
  private returnFocus: HTMLElement | null = null;
  private shown = false;

  constructor() {
    effect(() => {
      const p = this.panel();
      if (p && !this.shown) {
        this.shown = true;
        this.returnFocus = document.activeElement as HTMLElement | null;
        document.body.style.overflow = 'hidden';
        queueMicrotask(() => (p.nativeElement.querySelector<HTMLElement>('input, select, textarea') ?? p.nativeElement).focus());
      } else if (!p && this.shown) {
        this.shown = false;
        document.body.style.overflow = '';
        this.returnFocus?.focus?.();
        this.returnFocus = null;
      }
    });
  }

  trap(event: KeyboardEvent) {
    if (event.key !== 'Tab') return;
    const items = this.panel()?.nativeElement.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]');
    if (!items?.length) return;
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
}
