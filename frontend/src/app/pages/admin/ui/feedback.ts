import { ChangeDetectionStrategy, Component, ElementRef, Injectable, effect, inject, signal, viewChild } from '@angular/core';
import { IconComponent } from './icon.component';

// ---------------------------------------------------------------- Toasts

export type ToastKind = 'success' | 'error' | 'info';
export interface Toast { id: number; kind: ToastKind; message: string; action?: { label: string; run: () => void }; }

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private nextId = 1;

  show(message: string, kind: ToastKind = 'info', action?: Toast['action'], timeout = 4200) {
    const id = this.nextId++;
    this.toasts.update(list => [...list.slice(-3), { id, kind, message, action }]);
    setTimeout(() => this.dismiss(id), timeout);
  }
  success(message: string, action?: Toast['action']) { this.show(message, 'success', action); }
  /** Shows the API's message when there is one (the API returns { message } for 400s, ProblemDetails for validation). */
  error(err: unknown, fallback = 'Something went wrong. Please try again.') {
    const e = err as { error?: { message?: string; title?: string; errors?: Record<string, string[]> }; status?: number };
    const validation = e?.error?.errors ? Object.values(e.error.errors).flat()[0] : undefined;
    const message = e?.status === 0 ? 'Can’t reach the server. Check that the API is running.' : e?.error?.message || validation || e?.error?.title || fallback;
    this.show(message, 'error', undefined, 6000);
  }
  dismiss(id: number) { this.toasts.update(list => list.filter(t => t.id !== id)); }
}

@Component({
  selector: 'studio-toasts',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toast-stack" role="region" aria-label="Notifications" aria-live="polite">
      @for (t of toasts.toasts(); track t.id) {
        <div class="toast" [class]="'toast toast-' + t.kind" role="status">
          <s-icon [name]="t.kind === 'success' ? 'check' : t.kind === 'error' ? 'alert' : 'info'" [size]="17" />
          <span class="toast-message">{{ t.message }}</span>
          @if (t.action) { <button type="button" class="toast-action" (click)="t.action.run(); toasts.dismiss(t.id)">{{ t.action.label }}</button> }
          <button type="button" class="toast-close" aria-label="Dismiss" (click)="toasts.dismiss(t.id)"><s-icon name="close" [size]="15" /></button>
        </div>
      }
    </div>`
})
export class ToastsComponent { toasts = inject(ToastService); }

// ---------------------------------------------------------------- Confirm dialog

export interface ConfirmOptions { title: string; message: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean; }

@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly current = signal<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  ask(options: ConfirmOptions): Promise<boolean> {
    this.current()?.resolve(false);
    return new Promise(resolve => this.current.set({ ...options, resolve }));
  }
  settle(ok: boolean) { const c = this.current(); this.current.set(null); c?.resolve(ok); }
}

@Component({
  selector: 'studio-confirm',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (confirm.current(); as c) {
      <div class="modal-backdrop" (click)="confirm.settle(false)"></div>
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message" (keydown.escape)="confirm.settle(false)">
        <div class="modal-icon" [class.danger]="c.danger"><s-icon [name]="c.danger ? 'alert' : 'info'" [size]="20" /></div>
        <h2 id="confirm-title">{{ c.title }}</h2>
        <p id="confirm-message">{{ c.message }}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" (click)="confirm.settle(false)">{{ c.cancelLabel || 'Cancel' }}</button>
          <button #confirmButton type="button" class="btn" [class.btn-danger]="c.danger" [class.btn-primary]="!c.danger" (click)="confirm.settle(true)">{{ c.confirmLabel || 'Confirm' }}</button>
        </div>
      </div>
    }`
})
export class ConfirmDialogComponent {
  confirm = inject(ConfirmService);
  private button = viewChild<ElementRef<HTMLButtonElement>>('confirmButton');
  constructor() { effect(() => { const b = this.button(); if (b) queueMicrotask(() => b.nativeElement.focus()); }); }
}
