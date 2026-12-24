import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/services/auth.service';
import { QuestionService } from '../../core/services/question.service';

/** Sold out: leave an email address and hear once when it is back. */
@Component({
  selector: 'app-stock-alert',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (done(); as text) { <p class="done" role="status"><strong>You’re on the list.</strong> {{ text }}</p> }
    @else {
      <form (ngSubmit)="send()" novalidate>
        <label for="alert-email">Tell me when it’s back</label>
        <div><input id="alert-email" name="email" type="email" autocomplete="email" placeholder="Your email address" [ngModel]="email()" (ngModelChange)="email.set($event)" [attr.aria-invalid]="!!error()" aria-describedby="alert-note" />
          <button type="submit" [disabled]="sending()">{{ sending() ? 'Saving…' : 'Email me' }}</button></div>
        <p id="alert-note" [class.error]="error()" [attr.role]="error() ? 'alert' : null">{{ error() || 'One email when it’s in stock, nothing else.' }}</p>
      </form>
    }`,
  styles: [`
    :host { display: block; margin-top: 16px; }
    form, .done { padding: 18px 20px; border-radius: 18px; background: #fff; }
    label { font-weight: 650; }
    div { display: flex; gap: 8px; margin: 10px 0 8px; }
    input { flex: 1; min-width: 0; min-height: 46px; padding: 0 16px; border: 1px solid #c9d1c4; border-radius: 99px; background: #fff; color: var(--ink); font-size: 16px; }
    button { min-height: 46px; padding: 0 22px; border: 0; border-radius: 99px; background: var(--brand-dark); color: #fff; font-weight: 650; white-space: nowrap; }
    button:disabled { opacity: .6; }
    p { margin: 0; font-size: 14px; color: #4a524b; } p.error { color: var(--danger); }
  `]
})
export class StockAlertComponent {
  private api = inject(QuestionService);
  readonly productId = input.required<string>();
  readonly variantId = input<string>();
  email = signal(inject(AuthService).user()?.email ?? '');
  sending = signal(false);
  error = signal('');
  done = signal('');
  constructor() { effect(() => { this.variantId(); this.done.set(''); }); }

  send() {
    const email = this.email().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { this.error.set('Enter a valid email address, like name@example.com.'); return; }
    this.sending.set(true); this.error.set('');
    this.api.tellMe(this.productId(), email, this.variantId()).subscribe({
      next: r => { this.sending.set(false); this.done.set(r.message); },
      error: e => { this.sending.set(false); this.error.set(e?.status === 429 ? 'Too many requests. Please try again in a few minutes.' : e?.error?.message || 'We couldn’t save that. Please try again.'); }
    });
  }
}
