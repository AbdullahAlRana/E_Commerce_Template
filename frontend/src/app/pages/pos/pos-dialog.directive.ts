import { AfterViewInit, Directive, ElementRef, OnDestroy, inject } from '@angular/core';

/** Moves focus into a dialog, keeps Tab inside it and gives focus back when it closes. */
@Directive({ selector: '[posDialog]', standalone: true, host: { role: 'dialog', 'aria-modal': 'true', tabindex: '-1', '(keydown.tab)': 'cycle($event, false)', '(keydown.shift.tab)': 'cycle($event, true)' } })
export class PosDialogDirective implements AfterViewInit, OnDestroy {
  private host: HTMLElement = inject(ElementRef).nativeElement;
  private before = document.activeElement as HTMLElement | null;

  ngAfterViewInit() { setTimeout(() => (this.host.querySelector<HTMLElement>('[data-autofocus]') ?? this.host).focus()); }
  ngOnDestroy() { if (this.before?.isConnected) this.before.focus(); }

  cycle(e: Event, back: boolean) {
    const items = [...this.host.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')].filter(x => x.offsetParent !== null);
    if (!items.length) return;
    const edge = back ? items[0] : items[items.length - 1];
    if (document.activeElement === edge || document.activeElement === this.host) { e.preventDefault(); (back ? items[items.length - 1] : items[0]).focus(); }
  }
}
